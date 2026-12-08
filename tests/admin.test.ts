import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { newestVersion } from './helpers/activities';
import { as } from './helpers/api';
import { prisma } from '../src/db/prisma';
import {
  createAdministratorToken,
  createParentToken,
  createRepresentativeToken,
} from '../src/services/auth.service';

// These tests use the real test database (local_heroes_test), like tests/activities.test.ts.

let administratorId: number;
let adminToken: string;
// What a logged-in parent sees (the full list and the details need a login).
let parentToken: string;
let sportId: number;

async function createClub(name: string, approvalStatus: 'PENDING' | 'APPROVED' = 'PENDING') {
  const club = await prisma.sportsClub.create({
    data: {
      name,
      address: 'Teststraat 1, Eindhoven',
      approvalStatus,
      reviewedAt: approvalStatus === 'PENDING' ? null : new Date(),
      representatives: {
        create: { name: 'Rep', email: `rep@${name.toLowerCase()}.nl`, passwordHash: 'not-used' },
      },
    },
    include: { representatives: true },
  });
  return { club, token: createRepresentativeToken(club.representatives[0]!.id) };
}

async function createActivity(clubToken: string, name = 'Voetbaltraining O10') {
  const res = await request(app)
    .post('/api/activities')
    .set('Authorization', `Bearer ${clubToken}`)
    .send({
      name,
      description: 'Wekelijkse training voor kinderen tot 10 jaar.',
      sportId,
      minAge: 8,
      maxAge: 10,
      locationType: 'OUTDOOR',
      location: 'Sportpark Eindhoven Noord',
      schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:30' }],
      costItems: [],
    });
  expect(res.status).toBe(201);
  return res.body as { id: number; name: string; approvalStatus: string };
}

function review(
  type: 'clubs' | 'activities',
  id: number,
  approvalStatus: string,
  token = adminToken,
) {
  return request(app)
    .put(`/api/admin/${type}/${id}/approval-status`)
    .set('Authorization', `Bearer ${token}`)
    .send({ approvalStatus });
}

function adminGet(url: string, token = adminToken) {
  return request(app).get(url).set('Authorization', `Bearer ${token}`);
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
  await prisma.administrator.deleteMany();

  sportId = (await prisma.sport.create({ data: { name: 'Voetbal' } })).id;
  const administrator = await prisma.administrator.create({
    data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash: 'not-used' },
  });
  administratorId = administrator.id;
  adminToken = createAdministratorToken(administrator.id);
  const parent = await prisma.parent.create({
    data: { email: 'ouder@example.com', passwordHash: 'not-used-here' },
  });
  parentToken = createParentToken(parent.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('access to /api/admin', () => {
  it('returns 401 without a token', async () => {
    const res = await request(app).get('/api/admin/clubs');

    expect(res.status).toBe(401);
  });

  it("returns 401 for a club representative's token: a club cannot approve itself", async () => {
    const { club, token } = await createClub('OwnClub');

    expect((await adminGet('/api/admin/clubs', token)).status).toBe(401);
    expect((await review('clubs', club.id, 'APPROVED', token)).status).toBe(401);
    expect(
      (await prisma.sportsClub.findUniqueOrThrow({ where: { id: club.id } })).approvalStatus,
    ).toBe('PENDING');
  });

  it("refuses an administrator's token where a club representative is needed", async () => {
    const res = await request(app)
      .post('/api/activities')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(401);
  });

  it('returns 401 once the administrator is deleted', async () => {
    await prisma.administrator.delete({ where: { id: administratorId } });

    expect((await adminGet('/api/admin/clubs')).status).toBe(401);
  });
});

describe('GET /api/admin/clubs', () => {
  it('lists clubs of every status, or only the requested one', async () => {
    await createClub('Wachtend');
    await createClub('Goedgekeurd', 'APPROVED');

    const all = await adminGet('/api/admin/clubs');
    const pending = await adminGet('/api/admin/clubs?approvalStatus=PENDING');

    expect(all.status).toBe(200);
    expect(all.body.data.map((c: { name: string }) => c.name)).toEqual(['Wachtend', 'Goedgekeurd']);
    expect(pending.body.data.map((c: { name: string }) => c.name)).toEqual(['Wachtend']);
    expect(pending.body.pagination.total).toBe(1);
  });

  it('returns 400 for an unknown status', async () => {
    const res = await adminGet('/api/admin/clubs?approvalStatus=MAYBE');

    expect(res.status).toBe(400);
  });

  it('shows a club that is not approved, which the public endpoint hides', async () => {
    const { club } = await createClub('Wachtend');

    expect((await adminGet(`/api/admin/clubs/${club.id}`)).body.name).toBe('Wachtend');
    expect((await request(app).get(`/api/clubs/${club.id}`)).status).toBe(404);
  });
});

describe('PUT /api/admin/clubs/:id/approval-status', () => {
  it('approves a club, records who did it and when, and makes it public', async () => {
    const { club } = await createClub('Wachtend');

    const res = await review('clubs', club.id, 'APPROVED');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: club.id, approvalStatus: 'APPROVED' });
    const saved = await prisma.sportsClub.findUniqueOrThrow({ where: { id: club.id } });
    expect(saved.reviewedById).toBe(administratorId);
    expect(saved.reviewedAt).toBeInstanceOf(Date);
    expect((await request(app).get(`/api/clubs/${club.id}`)).status).toBe(200);
  });

  it('rejects a club, which keeps it hidden', async () => {
    const { club } = await createClub('Wachtend');

    const res = await review('clubs', club.id, 'REJECTED');

    expect(res.status).toBe(200);
    expect(res.body.approvalStatus).toBe('REJECTED');
    expect((await request(app).get(`/api/clubs/${club.id}`)).status).toBe(404);
  });

  it('can change an earlier decision, e.g. take an approved club offline', async () => {
    const { club } = await createClub('Goedgekeurd', 'APPROVED');

    const res = await review('clubs', club.id, 'REJECTED');

    expect(res.body.approvalStatus).toBe('REJECTED');
    expect((await request(app).get('/api/clubs')).body.data).toEqual([]);
  });

  it.each([['PENDING'], ['approved'], [undefined]])(
    'returns 400 for approvalStatus %s',
    async (approvalStatus) => {
      const { club } = await createClub('Wachtend');

      const res = await review('clubs', club.id, approvalStatus as string);

      expect(res.status).toBe(400);
    },
  );

  it('returns 404 for an unknown club', async () => {
    const res = await review('clubs', 999999, 'APPROVED');

    expect(res.status).toBe(404);
  });

  it('keeps the decision when the administrator is deleted, and forgets who made it', async () => {
    const { club } = await createClub('Wachtend');
    await review('clubs', club.id, 'APPROVED');

    await prisma.administrator.delete({ where: { id: administratorId } });

    const saved = await prisma.sportsClub.findUniqueOrThrow({ where: { id: club.id } });
    expect(saved).toMatchObject({ approvalStatus: 'APPROVED', reviewedById: null });
  });
});

describe('reviewing activities', () => {
  it('starts every new activity as PENDING and hides it from parents', async () => {
    const { token } = await createClub('Club', 'APPROVED');

    const activity = await createActivity(token);

    expect(activity.approvalStatus).toBe('PENDING');
    expect((await as(parentToken).get('/api/activities')).body.data).toEqual([]);
    expect((await as(parentToken).get(`/api/activities/${activity.id}`)).status).toBe(404);
  });

  it('lists activities of every status for administrators, with the usual filters', async () => {
    const { token } = await createClub('Club', 'APPROVED');
    const first = await createActivity(token, 'Eerste');
    await createActivity(token, 'Tweede');
    await review('activities', first.id, 'APPROVED');

    const all = await adminGet('/api/admin/activities');
    const pending = await adminGet('/api/admin/activities?approvalStatus=PENDING&age=9');

    expect(all.body.data.map((a: { name: string }) => a.name)).toEqual(['Eerste', 'Tweede']);
    expect(pending.body.data.map((a: { name: string }) => a.name)).toEqual(['Tweede']);
    expect((await adminGet(`/api/admin/activities/${first.id}`)).body.name).toBe('Eerste');
  });

  it('approves an activity, records who did it and makes it public', async () => {
    const { token } = await createClub('Club', 'APPROVED');
    const activity = await createActivity(token);

    const res = await review('activities', activity.id, 'APPROVED');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: activity.id, approvalStatus: 'APPROVED' });
    const saved = await newestVersion(activity.id);
    expect(saved.reviewedById).toBe(administratorId);
    expect(saved.reviewedAt).toBeInstanceOf(Date);
    expect((await as(parentToken).get(`/api/activities/${activity.id}`)).status).toBe(200);
  });

  it('keeps an approved activity hidden until its club is approved too', async () => {
    const { club, token } = await createClub('Club');
    const activity = await createActivity(token);
    await review('activities', activity.id, 'APPROVED');

    expect((await as(parentToken).get(`/api/activities/${activity.id}`)).status).toBe(404);

    await review('clubs', club.id, 'APPROVED');

    expect((await as(parentToken).get(`/api/activities/${activity.id}`)).status).toBe(200);
    expect((await as(parentToken).get('/api/activities')).body.pagination.total).toBe(1);
  });

  it('rejects an activity, which keeps it hidden', async () => {
    const { token } = await createClub('Club', 'APPROVED');
    const activity = await createActivity(token);

    const res = await review('activities', activity.id, 'REJECTED');

    expect(res.body.approvalStatus).toBe('REJECTED');
    expect((await as(parentToken).get(`/api/activities/${activity.id}`)).status).toBe(404);
  });

  it('returns 404 for an unknown activity', async () => {
    const res = await review('activities', 999999, 'APPROVED');

    expect(res.status).toBe(404);
  });
});

describe('activity needs changes', () => {
  function decide(id: number, body: object) {
    return as(adminToken).put(`/api/admin/activities/${id}/approval-status`).send(body);
  }

  async function pendingActivity() {
    const { token } = await createClub('Club', 'APPROVED');
    return { token, activity: await createActivity(token) };
  }

  it('sends the activity back with a note that the club sees, hidden from parents', async () => {
    const { token, activity } = await pendingActivity();

    const res = await decide(activity.id, {
      approvalStatus: 'NEEDS_CHANGES',
      reviewNote: '  Vul de prijs van de kleding in.  ',
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      approvalStatus: 'NEEDS_CHANGES',
      reviewNote: 'Vul de prijs van de kleding in.',
    });
    const own = await as(token).get('/api/me/club/activities?approvalStatus=NEEDS_CHANGES');
    expect(own.body.data.map((a: { reviewNote: string }) => a.reviewNote)).toEqual([
      'Vul de prijs van de kleding in.',
    ]);
    expect((await as(parentToken).get(`/api/activities/${activity.id}`)).status).toBe(404);
    expect(
      (await adminGet('/api/admin/activities?approvalStatus=NEEDS_CHANGES')).body.pagination.total,
    ).toBe(1);
  });

  it('goes back to PENDING without the note when the club edits the activity', async () => {
    const { token, activity } = await pendingActivity();
    await decide(activity.id, { approvalStatus: 'NEEDS_CHANGES', reviewNote: 'Meer uitleg.' });

    const res = await as(token)
      .put(`/api/activities/${activity.id}`)
      .send({
        name: activity.name,
        description: 'Wekelijkse training voor kinderen tot 10 jaar, met uitleg.',
        sportId,
        minAge: 8,
        maxAge: 10,
        locationType: 'OUTDOOR',
        location: 'Sportpark Eindhoven Noord',
        schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:30' }],
        costItems: [],
      });

    expect(res.body).toMatchObject({ approvalStatus: 'PENDING', reviewNote: null });
  });

  it('returns 400 for NEEDS_CHANGES without a note, and changes nothing', async () => {
    const { activity } = await pendingActivity();

    for (const reviewNote of [undefined, null, '   ']) {
      const res = await decide(activity.id, { approvalStatus: 'NEEDS_CHANGES', reviewNote });
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].field).toBe('reviewNote');
    }
    expect((await newestVersion(activity.id)).approvalStatus).toBe('PENDING');
  });

  it('allows an optional note with REJECTED, but none with APPROVED', async () => {
    const { activity } = await pendingActivity();

    const approved = await decide(activity.id, { approvalStatus: 'APPROVED', reviewNote: 'Top!' });
    const rejected = await decide(activity.id, {
      approvalStatus: 'REJECTED',
      reviewNote: 'Dit is geen sportactiviteit.',
    });
    const rejectedWithout = await decide(activity.id, { approvalStatus: 'REJECTED' });

    expect(approved.status).toBe(400);
    expect(rejected.body.reviewNote).toBe('Dit is geen sportactiviteit.');
    // A new decision replaces the old note.
    expect(rejectedWithout.body.reviewNote).toBeNull();
  });

  it('clears the note when an activity that needed changes is approved', async () => {
    const { activity } = await pendingActivity();
    await decide(activity.id, { approvalStatus: 'NEEDS_CHANGES', reviewNote: 'Meer uitleg.' });

    const res = await decide(activity.id, { approvalStatus: 'APPROVED' });

    expect(res.body).toMatchObject({ approvalStatus: 'APPROVED', reviewNote: null });
  });

  it('is not a decision for a club', async () => {
    const { club } = await createClub('Wachtend');

    const res = await review('clubs', club.id, 'NEEDS_CHANGES');

    expect(res.status).toBe(400);
  });

  it('returns 401 when a club tries to decide', async () => {
    const { token, activity } = await pendingActivity();

    const res = await as(token)
      .put(`/api/admin/activities/${activity.id}/approval-status`)
      .send({ approvalStatus: 'NEEDS_CHANGES', reviewNote: 'Zelf goedgekeurd.' });

    expect(res.status).toBe(401);
  });

  it('refuses NEEDS_CHANGES without a note, and a club with NEEDS_CHANGES, in the database', async () => {
    const { club, activity } = await (async () => {
      const created = await createClub('Club', 'APPROVED');
      return { club: created.club, activity: await createActivity(created.token) };
    })();

    const version = await newestVersion(activity.id);
    await expect(
      prisma.activityVersion.update({
        where: { id: version.id },
        data: { approvalStatus: 'NEEDS_CHANGES', reviewedAt: new Date() },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.sportsClub.update({
        where: { id: club.id },
        data: { approvalStatus: 'NEEDS_CHANGES' },
      }),
    ).rejects.toThrow();
  });
});

describe('changing an approved activity', () => {
  // The approved version: one time slot and one cost item, so the test can see that both come back.
  function approvedBody() {
    return {
      name: 'Voetbaltraining O10',
      description: 'Wekelijkse training voor kinderen tot 10 jaar.',
      sportId,
      minAge: 8,
      maxAge: 10,
      locationType: 'OUTDOOR',
      location: 'Sportpark Eindhoven Noord',
      schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:30' }],
      costItems: [{ type: 'Contributie', amount: '20.00', frequency: 'MONTHLY' }],
    };
  }

  // A change to every part: the fields, the time slots and the cost items.
  function changedBody(name = 'Voetbaltraining O10 (nieuw)') {
    return {
      ...approvedBody(),
      name,
      minAge: 9,
      schedules: [{ dayOfWeek: 'FRIDAY', startTime: '18:00', endTime: '19:00' }],
      costItems: [
        { type: 'Contributie', amount: '35.00', frequency: 'MONTHLY' },
        { type: 'Tenue', amount: '25.00', frequency: 'ONE_TIME' },
      ],
    };
  }

  async function approvedActivity() {
    const { token } = await createClub('Club', 'APPROVED');
    const created = await as(token).post('/api/activities').send(approvedBody());
    expect(created.status).toBe(201);
    expect((await review('activities', created.body.id, 'APPROVED')).status).toBe(200);
    return { token, id: created.body.id as number };
  }

  function edit(token: string, id: number, body: object) {
    return as(token).put(`/api/activities/${id}`).send(body);
  }

  function decide(id: number, body: object) {
    return as(adminToken).put(`/api/admin/activities/${id}/approval-status`).send(body);
  }

  // The activity's versions in the database, oldest first, and which one is approved (the API only
  // shows the newest).
  async function versionsOf(id: number) {
    const activity = await prisma.activity.findUniqueOrThrow({
      where: { id },
      include: { versions: { orderBy: { id: 'asc' } } },
    });
    return {
      versions: activity.versions.map(({ name, approvalStatus }) => ({ name, approvalStatus })),
      approved: activity.versions.find((v) => v.id === activity.approvedVersionId)?.name ?? null,
    };
  }

  // What parents saw before the change.
  function expectApprovedContent(activity: Record<string, unknown>) {
    expect(activity).toMatchObject({
      name: 'Voetbaltraining O10',
      minAge: 8,
      schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:30' }],
      costItems: [{ type: 'Contributie', amount: '20.00', frequency: 'MONTHLY' }],
    });
    expect(activity.costItems).toHaveLength(1);
  }

  it('hides the change from parents while it waits, and keeps the approved version', async () => {
    const { token, id } = await approvedActivity();

    const res = await edit(token, id, changedBody());

    expect(res.body).toMatchObject({
      approvalStatus: 'PENDING',
      name: 'Voetbaltraining O10 (nieuw)',
    });
    expect((await as(parentToken).get(`/api/activities/${id}`)).status).toBe(404);
    expect((await as(parentToken).get('/api/activities')).body.pagination.total).toBe(0);
    expect(await versionsOf(id)).toEqual({
      versions: [
        { name: 'Voetbaltraining O10', approvalStatus: 'APPROVED' },
        { name: 'Voetbaltraining O10 (nieuw)', approvalStatus: 'PENDING' },
      ],
      approved: 'Voetbaltraining O10',
    });
  });

  it('lists a waiting change by its new content and status', async () => {
    const { token, id } = await approvedActivity();
    await edit(token, id, changedBody());

    const ids = async (query: string) =>
      (await adminGet(`/api/admin/activities?${query}`)).body.data.map((a: { id: number }) => a.id);

    expect(await ids('approvalStatus=PENDING')).toEqual([id]);
    expect(await ids('approvalStatus=APPROVED')).toEqual([]);
    // The new version starts at 9; only the approved version allowed 8.
    expect(await ids('age=9')).toEqual([id]);
    expect(await ids('age=8')).toEqual([]);
  });

  it('restores the approved version when the change is rejected, visible to parents again', async () => {
    const { token, id } = await approvedActivity();
    await edit(token, id, changedBody());

    const res = await decide(id, { approvalStatus: 'REJECTED', reviewNote: 'Te duur.' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ approvalStatus: 'APPROVED', reviewNote: null });
    expectApprovedContent(res.body);
    const forParents = await as(parentToken).get(`/api/activities/${id}`);
    expect(forParents.status).toBe(200);
    expectApprovedContent(forParents.body);
    // The rejected change is deleted; the approved version is unchanged.
    expect(await versionsOf(id)).toEqual({
      versions: [{ name: 'Voetbaltraining O10', approvalStatus: 'APPROVED' }],
      approved: 'Voetbaltraining O10',
    });
    expect((await newestVersion(id)).reviewedById).toBe(administratorId);
  });

  it('keeps the new version when the change is approved, and deletes the old one', async () => {
    const { token, id } = await approvedActivity();
    await edit(token, id, changedBody());

    const res = await decide(id, { approvalStatus: 'APPROVED' });

    expect(res.body).toMatchObject({
      approvalStatus: 'APPROVED',
      name: 'Voetbaltraining O10 (nieuw)',
    });
    expect(res.body.costItems).toHaveLength(2);
    expect(await versionsOf(id)).toEqual({
      versions: [{ name: 'Voetbaltraining O10 (nieuw)', approvalStatus: 'APPROVED' }],
      approved: 'Voetbaltraining O10 (nieuw)',
    });
    // The old version's time slots and cost items went with it.
    expect(await prisma.activitySchedule.count()).toBe(1);
    expect(await prisma.costItem.count()).toBe(2);
    expect((await as(parentToken).get(`/api/activities/${id}`)).body.name).toBe(
      'Voetbaltraining O10 (nieuw)',
    );
  });

  it('restores the approved version, not the first change, when the club edits twice', async () => {
    const { token, id } = await approvedActivity();
    await edit(token, id, changedBody('Eerste wijziging'));
    await edit(token, id, changedBody('Tweede wijziging'));

    // The second change replaced the first: never more than two versions.
    expect((await versionsOf(id)).versions).toEqual([
      { name: 'Voetbaltraining O10', approvalStatus: 'APPROVED' },
      { name: 'Tweede wijziging', approvalStatus: 'PENDING' },
    ]);
    const res = await decide(id, { approvalStatus: 'REJECTED' });

    expectApprovedContent(res.body);
  });

  it('keeps the approved version through NEEDS_CHANGES until the final decision', async () => {
    const { token, id } = await approvedActivity();
    await edit(token, id, changedBody());

    const needsChanges = await decide(id, {
      approvalStatus: 'NEEDS_CHANGES',
      reviewNote: 'Leg uit waarom de prijs omhoog gaat.',
    });
    // Still hidden from parents while the club works on the change.
    const whileWaiting = await as(parentToken).get(`/api/activities/${id}`);
    await edit(token, id, changedBody('Met uitleg'));
    const rejected = await decide(id, { approvalStatus: 'REJECTED' });

    expect(needsChanges.body.approvalStatus).toBe('NEEDS_CHANGES');
    expect(whileWaiting.status).toBe(404);
    expect(rejected.body.approvalStatus).toBe('APPROVED');
    expectApprovedContent(rejected.body);
  });

  it('has nothing to restore for a new activity that was never approved', async () => {
    const { token } = await createClub('Club', 'APPROVED');
    const activity = await createActivity(token);
    await edit(token, activity.id, changedBody());

    const res = await decide(activity.id, { approvalStatus: 'REJECTED' });

    expect(res.body).toMatchObject({
      approvalStatus: 'REJECTED',
      name: 'Voetbaltraining O10 (nieuw)',
    });
    expect(await versionsOf(activity.id)).toEqual({
      versions: [{ name: 'Voetbaltraining O10 (nieuw)', approvalStatus: 'REJECTED' }],
      approved: null,
    });
  });

  it('takes an approved activity offline when the administrator rejects it without a change', async () => {
    const { id } = await approvedActivity();

    const res = await decide(id, { approvalStatus: 'REJECTED' });

    expect(res.body.approvalStatus).toBe('REJECTED');
    expect((await as(parentToken).get(`/api/activities/${id}`)).status).toBe(404);
    expect((await versionsOf(id)).approved).toBeNull();
  });

  it('keeps the approved version when two edits arrive at the same time', async () => {
    const { token, id } = await approvedActivity();

    const results = await Promise.all([
      edit(token, id, changedBody('Wijziging A')),
      edit(token, id, changedBody('Wijziging B')),
    ]);

    expect(results.map((res) => res.status)).toEqual([200, 200]);
    // The approved version and one change: the second edit replaced the first one.
    const { versions, approved } = await versionsOf(id);
    expect(versions).toHaveLength(2);
    expect(approved).toBe('Voetbaltraining O10');
    expectApprovedContent((await decide(id, { approvalStatus: 'REJECTED' })).body);
  });

  it("returns 403 for another club's activity and adds no version", async () => {
    const { id } = await approvedActivity();
    const other = await createClub('Andere', 'APPROVED');

    const res = await edit(other.token, id, changedBody());

    expect(res.status).toBe(403);
    expect((await versionsOf(id)).versions).toHaveLength(1);
  });
});

describe('database constraints', () => {
  it('refuses a PENDING club with a review date', async () => {
    const { club } = await createClub('Club');

    await expect(
      prisma.sportsClub.update({ where: { id: club.id }, data: { reviewedAt: new Date() } }),
    ).rejects.toThrow();
  });

  it('refuses two administrators with the same email', async () => {
    await expect(
      prisma.administrator.create({
        data: { name: 'Dubbel', email: 'beheerder@localheroes.nl', passwordHash: 'not-used' },
      }),
    ).rejects.toThrow();
  });
});
