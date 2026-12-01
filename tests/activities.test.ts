import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import type { Prisma } from '../src/generated/prisma/client';
import { createRepresentativeToken } from '../src/services/auth.service';

// These tests use the real test database (local_heroes_test), because what we want to prove
// (saving, filtering, cascading deletes) happens in the database.

let sportId: number;
let ownToken: string;
let otherToken: string;

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Voetbaltraining O10',
    description: 'Wekelijkse training voor kinderen tot 10 jaar.',
    sportId,
    minAge: 8,
    maxAge: 10,
    setting: 'OUTDOOR',
    weekday: 'WEDNESDAY',
    startTime: '17:00',
    endTime: '18:30',
    location: 'Sportpark Eindhoven Noord',
    costItems: [
      { type: 'MEMBERSHIP', amount: '15.50', frequency: 'MONTHLY' },
      { type: 'REGISTRATION', amount: 25, frequency: 'ONCE' },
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
  await prisma.activity.update({
    where: { id: created.id },
    data: { approvalStatus: 'APPROVED', reviewedAt: new Date() },
  });
  // Read back, because the approval also changes `updatedAt`.
  const res = await request(app).get(`/api/activities/${created.id}`);
  expect(res.body.approvalStatus).toBe('APPROVED');
  return res.body;
}

beforeEach(async () => {
  // Start every test with empty tables. Children first, because of the foreign keys.
  await prisma.costItem.deleteMany();
  await prisma.activity.deleteMany();
  await prisma.clubRepresentative.deleteMany();
  await prisma.sportsClub.deleteMany();
  await prisma.sport.deleteMany();

  sportId = (await prisma.sport.create({ data: { name: 'Voetbal' } })).id;
  ownToken = (await createClubWithRepresentative('OwnClub')).token;
  otherToken = (await createClubWithRepresentative('OtherClub')).token;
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
  it('saves the activity with all its cost items', async () => {
    const created = await createActivityAs(ownToken);

    expect(created.sport).toEqual({ id: sportId, name: 'Voetbal' });
    expect(created.club.name).toBe('OwnClub');
    expect(new Date(created.createdAt).toISOString()).toBe(created.createdAt);
    expect(created.costItems).toEqual([
      { id: expect.any(Number), type: 'MEMBERSHIP', amount: '15.50', frequency: 'MONTHLY' },
      { id: expect.any(Number), type: 'REGISTRATION', amount: '25.00', frequency: 'ONCE' },
    ]);
    expect(await prisma.costItem.count({ where: { activityId: created.id } })).toBe(2);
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
    ['endTime before startTime', { startTime: '18:00', endTime: '17:00' }, 'endTime'],
    ['an invalid time', { startTime: '25:00' }, 'startTime'],
    ['a too short name', { name: 'ab' }, 'name'],
    ['an unknown setting', { setting: 'ON_THE_MOON' }, 'setting'],
    [
      'a negative amount',
      { costItems: [{ type: 'OTHER', amount: '-5', frequency: 'ONCE' }] },
      'costItems.0.amount',
    ],
    [
      'an unknown frequency',
      { costItems: [{ type: 'OTHER', amount: '5', frequency: 'WEEKLY' }] },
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
      (await request(app).get(`/api/activities?age=${age}`)).body.data.map(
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

    const res = await request(app).get(`/api/activities?sportId=${judo.id}`);

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Judoles']);
  });

  it('filters on club', async () => {
    const { token: thirdToken, club: thirdClub } = await createClubWithRepresentative('ThirdClub');
    await createApprovedActivityAs(ownToken, { name: 'Van OwnClub' });
    await createApprovedActivityAs(thirdToken, { name: 'Van ThirdClub' });

    const res = await request(app).get(`/api/activities?clubId=${thirdClub.id}`);

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Van ThirdClub']);
  });

  it('paginates the results', async () => {
    for (const name of ['Een', 'Twee', 'Drie']) {
      await createApprovedActivityAs(ownToken, { name });
    }

    const res = await request(app).get('/api/activities?page=2&pageSize=2');

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Drie']);
    expect(res.body.pagination).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
  });

  it('only shows approved activities of approved clubs', async () => {
    await createApprovedActivityAs(ownToken, { name: 'Goedgekeurd' });
    await createActivityAs(ownToken, { name: 'Wacht op beoordeling' });
    const rejected = await createActivityAs(ownToken, { name: 'Afgewezen' });
    await prisma.activity.update({
      where: { id: rejected.id },
      data: { approvalStatus: 'REJECTED', reviewedAt: new Date() },
    });
    const pendingClub = await createClubWithRepresentative('PendingClub');
    await prisma.sportsClub.update({
      where: { id: pendingClub.club.id },
      data: { approvalStatus: 'PENDING' },
    });
    const ofPendingClub = await createActivityAs(pendingClub.token, {
      name: 'Van een club in beoordeling',
    });
    await prisma.activity.update({
      where: { id: ofPendingClub.id },
      data: { approvalStatus: 'APPROVED', reviewedAt: new Date() },
    });

    const res = await request(app).get('/api/activities');

    expect(res.body.data.map((a: { name: string }) => a.name)).toEqual(['Goedgekeurd']);
    expect(res.body.pagination.total).toBe(1);
  });

  it('returns 400 for an invalid age', async () => {
    const res = await request(app).get('/api/activities?age=abc');

    expect(res.status).toBe(400);
  });
});

describe('GET /api/activities/:id', () => {
  it('returns the details with sport, club contact and costs', async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await request(app).get(`/api/activities/${created.id}`);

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

    const res = await request(app).get(`/api/activities/${created.id}`);

    expect(res.status).toBe(404);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await request(app).get('/api/activities/999999');

    expect(res.status).toBe(404);
  });
});

describe('database constraints', () => {
  // The API already validates these, but the database must also refuse bad data that bypasses
  // the API (seeds, manual SQL). We write with Prisma directly to skip the validator.
  async function insertActivity(overrides: Partial<Prisma.ActivityUncheckedCreateInput>) {
    const club = await prisma.sportsClub.findFirstOrThrow();
    return prisma.activity.create({
      data: {
        name: 'Voetbaltraining',
        description: 'Training direct in de database.',
        sportId,
        clubId: club.id,
        minAge: 8,
        maxAge: 10,
        setting: 'OUTDOOR',
        weekday: 'WEDNESDAY',
        startTime: '17:00',
        endTime: '18:30',
        location: 'Sportpark',
        ...overrides,
      },
    });
  }

  it.each([
    ['minAge greater than maxAge', { minAge: 12, maxAge: 8 }],
    ['an invalid time', { startTime: '9:00' }],
    ['endTime before startTime', { startTime: '18:00', endTime: '17:00' }],
    ['a blank name', { name: '   ' }],
  ])('rejects %s', async (_case, overrides) => {
    await expect(insertActivity(overrides)).rejects.toThrow();
    expect(await prisma.activity.count()).toBe(0);
  });

  it('rejects a negative cost amount', async () => {
    const activity = await insertActivity({});

    await expect(
      prisma.costItem.create({
        data: { activityId: activity.id, type: 'OTHER', amount: '-1.00', frequency: 'ONCE' },
      }),
    ).rejects.toThrow();
  });
});

describe('PUT /api/activities/:id', () => {
  it('updates the activity and replaces its cost items', async () => {
    const created = await createActivityAs(ownToken);

    const res = await request(app)
      .put(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${ownToken}`)
      .send(
        validBody({
          name: 'Nieuwe naam',
          costItems: [{ type: 'EQUIPMENT', amount: '9.99', frequency: 'YEARLY' }],
        }),
      );

    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Nieuwe naam');
    expect(res.body.createdAt).toBe(created.createdAt);
    expect(res.body.costItems).toEqual([
      { id: expect.any(Number), type: 'EQUIPMENT', amount: '9.99', frequency: 'YEARLY' },
    ]);
    // The old cost items are gone from the database, not just from the response.
    expect(await prisma.costItem.count()).toBe(1);
  });

  it('sends an approved activity back to PENDING, so the changes are reviewed', async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await request(app)
      .put(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${ownToken}`)
      .send(validBody({ name: 'Nieuwe naam', approvalStatus: 'APPROVED' }));

    expect(res.status).toBe(200);
    expect(res.body.approvalStatus).toBe('PENDING');
    expect(await prisma.activity.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({
      approvalStatus: 'PENDING',
      reviewedAt: null,
      reviewedById: null,
    });
    expect((await request(app).get(`/api/activities/${created.id}`)).status).toBe(404);
  });

  it('leaves the activity unchanged when the input is invalid', async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await request(app)
      .put(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${ownToken}`)
      .send(validBody({ name: 'Nieuwe naam', costItems: [{ type: 'OTHER', amount: '-1' }] }));

    expect(res.status).toBe(400);
    expect((await request(app).get(`/api/activities/${created.id}`)).body).toEqual(created);
  });

  it("returns 403 for another club's activity and changes nothing", async () => {
    const created = await createApprovedActivityAs(ownToken);

    const res = await request(app)
      .put(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send(validBody({ name: 'Overgenomen' }));

    expect(res.status).toBe(403);
    expect((await request(app).get(`/api/activities/${created.id}`)).body.name).toBe(created.name);
  });
});

describe('DELETE /api/activities/:id', () => {
  it('deletes the activity and its cost items', async () => {
    const created = await createActivityAs(ownToken);

    const res = await request(app)
      .delete(`/api/activities/${created.id}`)
      .set('Authorization', `Bearer ${ownToken}`);

    expect(res.status).toBe(204);
    expect(await prisma.activity.count()).toBe(0);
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
