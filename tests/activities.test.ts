import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import type { Prisma } from '../src/generated/prisma/client';
import { createParentToken, createRepresentativeToken } from '../src/services/auth.service';
import { insertActivity, newestVersion, setActivityStatus } from './helpers/activities';
import { as } from './helpers/api';

// These tests use the real test database (local_heroes_test), because what we want to prove
// (saving, filtering, cascading deletes) happens in the database.

let sportId: number;
let ownToken: string;
let otherToken: string;
// Reading the full list and the details needs a login (visitors get a preview, tested below).
let parentId: number;
let parentToken: string;

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Voetbaltraining O10',
    description: 'Wekelijkse training voor kinderen tot 10 jaar.',
    sportId,
    minAge: 8,
    maxAge: 10,
    locationType: 'OUTDOOR',
    location: 'Sportpark Eindhoven Noord',
    schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:30' }],
    costItems: [
      { type: 'Contributie', amount: '15.50', frequency: 'MONTHLY' },
      { type: 'Inschrijfgeld', amount: 25, frequency: 'ONE_TIME' },
    ],
    ...overrides,
  };
}

// Approved, so its activities can become visible to parents. tests/admin.test.ts covers the rest.
async function createClubWithRepresentative(name: string) {
  const club = await prisma.sportsClub.create({
    data: {
      name,
      approvalStatus: 'APPROVED',
      description: 'Een sportclub voor de tests.',
      address: 'Teststraat 1, Eindhoven',
      contactName: 'Contact',
      contactPhone: '040 123 4567',
      contactEmail: `info@${name.toLowerCase()}.nl`,
      representatives: {
        create: { name: 'Rep', email: `rep@${name.toLowerCase()}.nl`, passwordHash: 'not-used' },
      },
    },
    include: { representatives: true },
  });
  return { club, token: createRepresentativeToken(club.representatives[0].id) };
}

async function createActivityAs(token: string, overrides: Record<string, unknown> = {}) {
  const res = await request(app)
    .post('/api/activities')
    .set('Authorization', `Bearer ${token}`)
    .send(validBody(overrides));
  expect(res.status).toBe(201);
  return res.body;
}

/** Like an administrator approving it (written directly, see tests/admin.test.ts for the API). */
async function createApprovedActivityAs(token: string, overrides: Record<string, unknown> = {}) {
  const created = await createActivityAs(token, overrides);
  await setActivityStatus(created.id, 'APPROVED');
  // Read back, because the approval also changes `updatedAt`.
  const res = await as(parentToken).get(`/api/activities/${created.id}`);
  expect(res.body.approvalStatus).toBe('APPROVED');
  return res.body;
}

beforeEach(async () => {
  // Start every test with empty tables. Children first, because of the foreign keys.
  await prisma.interest.deleteMany();
  await prisma.savedActivity.deleteMany();
  await prisma.childFavouriteSport.deleteMany();
  await prisma.child.deleteMany();
  await prisma.parent.deleteMany();
  await prisma.costItem.deleteMany();
  await prisma.activitySchedule.deleteMany();
  await prisma.activityVersion.deleteMany();
  await prisma.activity.deleteMany();
  await prisma.clubRepresentative.deleteMany();
  await prisma.sportsClub.deleteMany();
  await prisma.sport.deleteMany();

  sportId = (await prisma.sport.create({ data: { name: 'Voetbal' } })).id;
  ownToken = (await createClubWithRepresentative('OwnClub')).token;
  otherToken = (await createClubWithRepresentative('OtherClub')).token;
  const parent = await prisma.parent.create({
    data: { email: 'ouder@example.com', passwordHash: 'not-used-here' },
  });
  parentId = parent.id;
  parentToken = createParentToken(parent.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/sports', () => {
  it('returns the sports sorted by name', async () => {
    await prisma.sport.create({ data: { name: 'Judo' } });

    const res = await request(app).get('/api/sports');

    expect(res.status).toBe(200);
    expect(res.body.data.map((s: { name: string }) => s.name)).toEqual(['Judo', 'Voetbal']);
  });
});

describe('POST /api/activities', () => {
  it('saves the activity with all its time slots and cost items', async () => {
    const created = await createActivityAs(ownToken);

    expect(created.sport).toEqual({ id: sportId, name: 'Voetbal' });
    expect(created.club.name).toBe('OwnClub');
    expect(new Date(created.createdAt).toISOString()).toBe(created.createdAt);
    expect(created.locationType).toBe('OUTDOOR');
    expect(created.schedules).toEqual([
      { id: expect.any(Number), dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:30' },
    ]);
    expect(created.costItems).toEqual([
      { id: expect.any(Number), type: 'Contributie', amount: '15.50', frequency: 'MONTHLY' },
      { id: expect.any(Number), type: 'Inschrijfgeld', amount: '25.00', frequency: 'ONE_TIME' },
    ]);
    expect(
      await prisma.costItem.count({ where: { activityVersion: { activityId: created.id } } }),
    ).toBe(2);
  });

  it('sorts the time slots from Monday to Sunday, then by start time', async () => {
    const created = await createActivityAs(ownToken, {
      schedules: [
        { dayOfWeek: 'SATURDAY', startTime: '09:00', endTime: '10:00' },
        { dayOfWeek: 'MONDAY', startTime: '19:00', endTime: '20:00' },
        { dayOfWeek: 'MONDAY', startTime: '17:00', endTime: '18:00' },
      ],
    });

    expect(
      created.schedules.map(
        (slot: { dayOfWeek: string; startTime: string }) => `${slot.dayOfWeek} ${slot.startTime}`,
      ),
    ).toEqual(['MONDAY 17:00', 'MONDAY 19:00', 'SATURDAY 09:00']);
  });

  it('allows two slots on the same day that only touch', async () => {
    const created = await createActivityAs(ownToken, {
      schedules: [
        { dayOfWeek: 'MONDAY', startTime: '17:00', endTime: '18:00' },
        { dayOfWeek: 'MONDAY', startTime: '18:00', endTime: '19:00' },
      ],
    });

    expect(created.schedules).toHaveLength(2);
  });

  it('allows an empty cost list for a free activity', async () => {
    const created = await createActivityAs(ownToken, { costItems: [] });

    expect(created.costItems).toEqual([]);
  });

  it('uses the club of the logged-in representative, not a clubId from the body', async () => {
    const { club: otherClub } = await createClubWithRepresentative('ThirdClub');

    const created = await createActivityAs(ownToken, { clubId: otherClub.id });

    expect(created.club.name).toBe('OwnClub');
  });

  it('returns 401 without a token', async () => {
    const res = await request(app).post('/api/activities').send(validBody());

    expect(res.status).toBe(401);
    expect(await prisma.activity.count()).toBe(0);
  });

  it('returns 401 with an invalid token', async () => {
    const res = await request(app)
      .post('/api/activities')
      .set('Authorization', 'Bearer not-a-real-token')
      .send(validBody());

    expect(res.status).toBe(401);
  });

  it.each([
    ['minAge greater than maxAge', { minAge: 12, maxAge: 8 }, 'minAge'],
    ['a negative age', { minAge: -1 }, 'minAge'],
    [
      'endTime before startTime',
      { schedules: [{ dayOfWeek: 'MONDAY', startTime: '18:00', endTime: '17:00' }] },
      'schedules.0.endTime',
    ],
    [
      'an invalid time',
      { schedules: [{ dayOfWeek: 'MONDAY', startTime: '25:00', endTime: '26:00' }] },
      'schedules.0.startTime',
    ],
    [
      'an unknown day',
      { schedules: [{ dayOfWeek: 'SOMEDAY', startTime: '17:00', endTime: '18:00' }] },
      'schedules.0.dayOfWeek',
    ],
    [
      'overlapping time slots on the same day',
      {
        schedules: [
          { dayOfWeek: 'MONDAY', startTime: '17:00', endTime: '18:30' },
          { dayOfWeek: 'MONDAY', startTime: '18:00', endTime: '19:00' },
        ],
      },
      'schedules.1',
    ],
    ['no time slots', { schedules: [] }, 'schedules'],
    ['missing time slots', { schedules: undefined }, 'schedules'],
    ['a too short name', { name: 'ab' }, 'name'],
    ['an unknown location type', { locationType: 'ON_THE_MOON' }, 'locationType'],
    [
      'a negative amount',
      { costItems: [{ type: 'Overig', amount: '-5', frequency: 'ONE_TIME' }] },
      'costItems.0.amount',
    ],
    [
      'a blank cost type',
      { costItems: [{ type: '   ', amount: '5', frequency: 'ONE_TIME' }] },
      'costItems.0.type',
    ],
    [
      'a frequency that no longer exists',
      { costItems: [{ type: 'Les', amount: '5', frequency: 'PER_SESSION' }] },
      'costItems.0.frequency',
    ],
    ['missing cost items', { costItems: undefined }, 'costItems'],
  ])('returns 400 for %s', async (_case, overrides, field) => {
    const res = await request(app)
      .post('/api/activities')
      .set('Authorization', `Bearer ${ownToken}`)
      .send(validBody(overrides));

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
    expect(await prisma.activity.count()).toBe(0);
  });

  it('returns 400 when the sport does not exist', async () => {
    const res = await request(app)
      .post('/api/activities')
      .set('Authorization', `Bearer ${ownToken}`)
      .send(validBody({ sportId: sportId + 1000 }));

    expect(res.status).toBe(400);
    expect(await prisma.sport.count()).toBe(1);
  });
});

describe('GET /api/activities', () => {
  it('filters on child age, including the min and max age themselves', async () => {
    await createApprovedActivityAs(ownToken, { name: 'Kleuters', minAge: 4, maxAge: 6 });
    await createApprovedActivityAs(ownToken, { name: 'Jeugd', minAge: 6, maxAge: 10 });
    await createApprovedActivityAs(ownToken, { name: 'Tieners', minAge: 11, maxAge: 15 });

    const names = async (age: number) =>
      (await as(parentToken).get(`/api/activities?age=${age}`)).body.data.map(
        (a: { name: string }) => a.name,
      );

    expect(await names(6)).toEqual(['Kleuters', 'Jeugd']);
    expect(await names(10)).toEqual(['Jeugd']);
    expect(await names(16)).toEqual([]);
  });

  it('filters on sport', async () => {
    const judo = await prisma.sport.create({ data: { name: 'Judo' } });
    await createApprovedActivityAs(ownToken, { name: 'Voetbal' });
    await createApprovedActivityAs(ownToken, { name: 'Judoles', sportId: judo.id });

    const res = await as(parentToken).get(`/api/activities?sportId=${judo.id}`);

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Judoles']);
  });

  it('filters on club', async () => {
    const { token: thirdToken, club: thirdClub } = await createClubWithRepresentative('ThirdClub');
    await createApprovedActivityAs(ownToken, { name: 'Van OwnClub' });
    await createApprovedActivityAs(thirdToken, { name: 'Van ThirdClub' });

    const res = await as(parentToken).get(`/api/activities?clubId=${thirdClub.id}`);

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Van ThirdClub']);
  });

  it('paginates the results', async () => {
    for (const name of ['Een', 'Twee', 'Drie']) {
      await createApprovedActivityAs(ownToken, { name });
    }

    const res = await as(parentToken).get('/api/activities?page=2&pageSize=2');

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Drie']);
    expect(res.body.pagination).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
  });

  it('only shows approved activities of approved clubs', async () => {
    await createApprovedActivityAs(ownToken, { name: 'Goedgekeurd' });
    await createActivityAs(ownToken, { name: 'Wacht op beoordeling' });
    const rejected = await createActivityAs(ownToken, { name: 'Afgewezen' });
    await setActivityStatus(rejected.id, 'REJECTED');
    const pendingClub = await createClubWithRepresentative('PendingClub');
    await prisma.sportsClub.update({
      where: { id: pendingClub.club.id },
      data: { approvalStatus: 'PENDING' },
    });
    const ofPendingClub = await createActivityAs(pendingClub.token, {
      name: 'Van een club in beoordeling',
    });
    await setActivityStatus(ofPendingClub.id, 'APPROVED');

    const res = await as(parentToken).get('/api/activities');

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Goedgekeurd']);
    expect(res.body.pagination.total).toBe(1);
  });

  it('returns 400 for an invalid age', async () => {
    const res = await as(parentToken).get('/api/activities?age=abc');

    expect(res.status).toBe(400);
  });
});

describe('GET /api/activities without an account (preview)', () => {
  it('shows only the first two activities, with the total so the rest can be blurred', async () => {
    for (const name of ['Een', 'Twee', 'Drie']) {
      await createApprovedActivityAs(ownToken, { name });
    }

    // Also when the visitor asks for more: the preview size is fixed.
    const res = await request(app).get('/api/activities?page=2&pageSize=50');

    expect(res.status).toBe(200);
    expect(res.body.preview).toBe(true);
    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Een', 'Twee']);
    expect(res.body.pagination).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
  });

  it('applies the filters to the preview too', async () => {
    const judo = await prisma.sport.create({ data: { name: 'Judo' } });
    await createApprovedActivityAs(ownToken, { name: 'Voetbal' });
    await createApprovedActivityAs(ownToken, { name: 'Judoles', sportId: judo.id });

    const res = await request(app).get(`/api/activities?sportId=${judo.id}`);

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Judoles']);
    expect(res.body.pagination.total).toBe(1);
  });

  it('shows the whole list with preview false to any logged-in account', async () => {
    for (const name of ['Een', 'Twee', 'Drie']) {
      await createApprovedActivityAs(ownToken, { name });
    }

    for (const token of [parentToken, otherToken]) {
      const res = await as(token).get('/api/activities');
      expect(res.body.preview).toBe(false);
      expect(res.body.data).toHaveLength(3);
    }
  });

  it('returns 401 for an invalid token instead of quietly showing the preview', async () => {
    const res = await as('not-a-token').get('/api/activities');

    expect(res.status).toBe(401);
  });

  it('returns 403 for a blocked parent', async () => {
    await prisma.parent.updateMany({ data: { blockedAt: new Date() } });

    expect((await as(parentToken).get('/api/activities')).status).toBe(403);
  });

  it('asks a visitor to log in for the details', async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await request(app).get(`/api/activities/${created.id}`);

    expect(res.status).toBe(401);
  });
});

describe('GET /api/activities?childId= (for one child)', () => {
  // Born in January, so the child has had their birthday this year whatever today's month is.
  async function createChild(age: number, favouriteSportIds: number[] = [], parent = parentId) {
    const child = await prisma.child.create({
      data: {
        parentId: parent,
        birthYear: new Date().getFullYear() - age,
        birthMonth: 1,
        favouriteSports: { create: favouriteSportIds.map((id) => ({ sportId: id })) },
      },
    });
    return child.id;
  }

  async function names(query: string) {
    const res = await as(parentToken).get(`/api/activities?${query}`);
    expect(res.status).toBe(200);
    return res.body.data.map((a: { name: string }) => a.name);
  }

  it("filters on the child's age and favourite sports", async () => {
    const judo = await prisma.sport.create({ data: { name: 'Judo' } });
    const tennis = await prisma.sport.create({ data: { name: 'Tennis' } });
    await createApprovedActivityAs(ownToken, { name: 'Voetbal 8-10' });
    await createApprovedActivityAs(ownToken, { name: 'Judo 8-10', sportId: judo.id });
    await createApprovedActivityAs(ownToken, { name: 'Tennis 8-10', sportId: tennis.id });
    await createApprovedActivityAs(ownToken, {
      name: 'Judo 12-14',
      sportId: judo.id,
      minAge: 12,
      maxAge: 14,
    });
    const childId = await createChild(9, [judo.id, tennis.id]);

    expect(await names(`childId=${childId}`)).toEqual(['Judo 8-10', 'Tennis 8-10']);
  });

  it('shows every sport for a child without favourites', async () => {
    const judo = await prisma.sport.create({ data: { name: 'Judo' } });
    await createApprovedActivityAs(ownToken, { name: 'Voetbal' });
    await createApprovedActivityAs(ownToken, { name: 'Judoles', sportId: judo.id });
    const childId = await createChild(9);

    expect(await names(`childId=${childId}`)).toEqual(['Voetbal', 'Judoles']);
  });

  it('lets a chosen sport win over the favourites', async () => {
    const judo = await prisma.sport.create({ data: { name: 'Judo' } });
    await createApprovedActivityAs(ownToken, { name: 'Voetbal' });
    await createApprovedActivityAs(ownToken, { name: 'Judoles', sportId: judo.id });
    const childId = await createChild(9, [judo.id]);

    expect(await names(`childId=${childId}&sportId=${sportId}`)).toEqual(['Voetbal']);
  });

  it("returns 404 for another parent's child", async () => {
    const other = await prisma.parent.create({
      data: { email: 'andere@example.com', passwordHash: 'not-used-here' },
    });
    const childId = await createChild(9, [], other.id);

    const res = await as(parentToken).get(`/api/activities?childId=${childId}`);

    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Child not found');
  });

  it('returns 401 for a visitor or a club representative', async () => {
    const childId = await createChild(9);

    expect((await request(app).get(`/api/activities?childId=${childId}`)).status).toBe(401);
    expect((await as(ownToken).get(`/api/activities?childId=${childId}`)).status).toBe(401);
  });

  it('returns 400 when childId and age are combined', async () => {
    const childId = await createChild(9);

    const res = await as(parentToken).get(`/api/activities?childId=${childId}&age=9`);

    expect(res.status).toBe(400);
  });
});

describe('GET /api/activities/:id', () => {
  it('returns the details with sport, club contact and costs', async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await as(parentToken).get(`/api/activities/${created.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(created);
    expect(res.body.club).toEqual({
      id: expect.any(Number),
      name: 'OwnClub',
      address: 'Teststraat 1, Eindhoven',
      contactName: 'Contact',
      contactPhone: '040 123 4567',
      contactEmail: 'info@ownclub.nl',
    });
  });

  it('returns 404 for an activity that is not approved yet', async () => {
    const created = await createActivityAs(ownToken);

    const res = await as(parentToken).get(`/api/activities/${created.id}`);

    expect(res.status).toBe(404);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await as(parentToken).get('/api/activities/999999');

    expect(res.status).toBe(404);
  });
});

describe('database constraints', () => {
  // The API already validates these, but the database must also refuse bad data that bypasses
  // the API (seeds, manual SQL). We write with Prisma directly to skip the validator.
  async function insertWithVersion(
    overrides: Partial<Prisma.ActivityVersionUncheckedCreateWithoutActivityInput>,
  ) {
    const club = await prisma.sportsClub.findFirstOrThrow();
    return insertActivity(club.id, {
      name: 'Voetbaltraining',
      description: 'Training direct in de database.',
      sportId,
      minAge: 8,
      maxAge: 10,
      locationType: 'OUTDOOR',
      location: 'Sportpark',
      ...overrides,
    });
  }

  it.each([
    ['minAge greater than maxAge', { minAge: 12, maxAge: 8 }],
    ['a blank name', { name: '   ' }],
  ])('rejects %s', async (_case, overrides) => {
    await expect(insertWithVersion(overrides)).rejects.toThrow();
    // The activity and its version are one write, so neither is left behind.
    expect(await prisma.activity.count()).toBe(0);
    expect(await prisma.activityVersion.count()).toBe(0);
  });

  it.each([
    ['an invalid time', '9:00', '18:30'],
    ['endTime before startTime', '18:00', '17:00'],
  ])('rejects a time slot with %s', async (_case, startTime, endTime) => {
    const { versionId } = await insertWithVersion({});

    await expect(
      prisma.activitySchedule.create({
        data: { activityVersionId: versionId, dayOfWeek: 'MONDAY', startTime, endTime },
      }),
    ).rejects.toThrow();
    expect(await prisma.activitySchedule.count()).toBe(0);
  });

  it.each([
    ['a negative amount', { amount: '-1.00' }],
    ['a blank type', { type: '   ' }],
  ])('rejects a cost item with %s', async (_case, overrides) => {
    const { versionId } = await insertWithVersion({});

    await expect(
      prisma.costItem.create({
        data: {
          activityVersionId: versionId,
          type: 'Overig',
          amount: '1.00',
          frequency: 'ONE_TIME',
          ...overrides,
        },
      }),
    ).rejects.toThrow();
    expect(await prisma.costItem.count()).toBe(0);
  });
});

describe('PUT /api/activities/:id', () => {
  it('updates the activity and replaces its time slots and cost items', async () => {
    const created = await createActivityAs(ownToken);

    const res = await request(app)
      .put(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${ownToken}`)
      .send(
        validBody({
          name: 'Nieuwe naam',
          schedules: [
            { dayOfWeek: 'TUESDAY', startTime: '16:00', endTime: '17:00' },
            { dayOfWeek: 'THURSDAY', startTime: '16:00', endTime: '17:00' },
          ],
          costItems: [{ type: 'Voetbalschoenen', amount: '9.99', frequency: 'YEARLY' }],
        }),
      );

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Nieuwe naam');
    expect(res.body.createdAt).toBe(created.createdAt);
    expect(res.body.schedules.map((slot: { dayOfWeek: string }) => slot.dayOfWeek)).toEqual([
      'TUESDAY',
      'THURSDAY',
    ]);
    expect(res.body.costItems).toEqual([
      { id: expect.any(Number), type: 'Voetbalschoenen', amount: '9.99', frequency: 'YEARLY' },
    ]);
    // The old time slots and cost items are gone from the database, not just from the response.
    expect(await prisma.activitySchedule.count()).toBe(2);
    expect(await prisma.costItem.count()).toBe(1);
  });

  it('changes updatedAt, which the admin list shows as the date of the last change', async () => {
    const created = await createActivityAs(ownToken);
    // An old date, so the test doesn't depend on the clock moving between two requests.
    const before = new Date('2026-01-01T00:00:00.000Z');
    await prisma.activity.update({ where: { id: created.id }, data: { updatedAt: before } });

    const res = await as(ownToken)
      .put(`/api/activities/${created.id}`)
      .send(validBody({ name: 'Nieuwe naam' }));

    expect(res.status).toBe(200);
    expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThan(before.getTime());
    expect(res.body.createdAt).toBe(created.createdAt);
  });

  it('sends an approved activity back to PENDING, so the changes are reviewed', async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await request(app)
      .put(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${ownToken}`)
      .send(validBody({ name: 'Nieuwe naam', approvalStatus: 'APPROVED' }));

    expect(res.status).toBe(200);
    expect(res.body.approvalStatus).toBe('PENDING');
    expect(await newestVersion(created.id)).toMatchObject({
      name: 'Nieuwe naam',
      approvalStatus: 'PENDING',
      reviewedAt: null,
      reviewedById: null,
    });
    expect((await as(parentToken).get(`/api/activities/${created.id}`)).status).toBe(404);
  });

  it('leaves the activity unchanged when the input is invalid', async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await request(app)
      .put(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${ownToken}`)
      .send(validBody({ name: 'Nieuwe naam', costItems: [{ type: 'Overig', amount: '-1' }] }));

    expect(res.status).toBe(400);
    expect((await as(parentToken).get(`/api/activities/${created.id}`)).body).toEqual(created);
  });

  it("returns 403 for another club's activity and changes nothing", async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await request(app)
      .put(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send(validBody({ name: 'Overgenomen' }));

    expect(res.status).toBe(403);
    expect((await as(parentToken).get(`/api/activities/${created.id}`)).body.name).toBe(
      created.name,
    );
  });
});

describe('DELETE /api/activities/:id', () => {
  it('deletes the activity, its versions, time slots and cost items', async () => {
    // Two versions: the approved one and a change that waits for a review.
    const created = await createApprovedActivityAs(ownToken);
    await as(ownToken)
      .put(`/api/activities/${created.id}`)
      .send(validBody({ name: 'Nieuw' }));
    expect(await prisma.activityVersion.count()).toBe(2);

    const res = await request(app)
      .delete(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${ownToken}`);

    expect(res.status).toBe(204);
    expect(await prisma.activity.count()).toBe(0);
    expect(await prisma.activityVersion.count()).toBe(0);
    expect(await prisma.activitySchedule.count()).toBe(0);
    expect(await prisma.costItem.count()).toBe(0);
  });

  it("returns 403 for another club's activity and keeps it", async () => {
    const created = await createActivityAs(ownToken);

    const res = await request(app)
      .delete(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${otherToken}`);

    expect(res.status).toBe(403);
    expect(await prisma.activity.count()).toBe(1);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await request(app)
      .delete('/api/activities/999999')
      .set('Authorization', `Bearer ${ownToken}`);

    expect(res.status).toBe(404);
  });
});
