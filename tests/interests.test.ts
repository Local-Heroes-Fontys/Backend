import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import { createAdministratorToken, createRepresentativeToken } from '../src/services/auth.service';

// Tests for interests: a parent shows interest in an activity, the club follows up.
// - parent: POST/GET/DELETE /api/parents/:parentId/interests (no login yet, parent from the URL)
//   - only for activities parents can see; the child is optional but must be the parent's own
//   - the same interest twice gives 409, also without a child
// - club: GET /api/interests and PUT /api/interests/:id/status, with a representative token
//   - a club only sees and changes interests in its own activities; someone else's is a 404
//   - the club sees the parent's email and the child's name and birth year, nothing more
// - deleting the parent, the child or the activity deletes the interest
//
// Uses the real test database (local_heroes_test). The tables are emptied before each test.

let parentId: number;
let otherParentId: number;
let childId: number;
let otherChildId: number;
let activityId: number;
let otherClubActivityId: number;
let pendingActivityId: number;
let clubToken: string;
let otherClubToken: string;

function interestsUrl(parent = parentId) {
  return `/api/parents/${parent}/interests`;
}

async function showInterest(body: object, parent = parentId) {
  const res = await request(app).post(interestsUrl(parent)).send(body);
  expect(res.status).toBe(201);
  return res.body as { id: number; status: string; child: unknown };
}

function clubGet(url: string, token = clubToken) {
  return request(app).get(url).set('Authorization', `Bearer ${token}`);
}

function setStatus(id: number, status: string, token = clubToken) {
  return request(app)
    .put(`/api/interests/${id}/status`)
    .set('Authorization', `Bearer ${token}`)
    .send({ status });
}

async function createClub(name: string) {
  const club = await prisma.sportsClub.create({
    data: {
      name,
      address: 'Teststraat 1, Eindhoven',
      approvalStatus: 'APPROVED',
      reviewedAt: new Date(),
      representatives: {
        create: { name: 'Rep', email: `rep@${name.toLowerCase()}.nl`, passwordHash: 'not-used' },
      },
    },
    include: { representatives: true },
  });
  return { clubId: club.id, token: createRepresentativeToken(club.representatives[0]!.id) };
}

async function createActivity(
  clubId: number,
  sportId: number,
  name: string,
  approvalStatus: 'PENDING' | 'APPROVED' = 'APPROVED',
) {
  const activity = await prisma.activity.create({
    data: {
      name,
      description: 'Wekelijkse training voor kinderen.',
      sportId,
      clubId,
      minAge: 6,
      maxAge: 12,
      locationType: 'OUTDOOR',
      location: 'Sportpark Eindhoven Noord',
      approvalStatus,
      reviewedAt: approvalStatus === 'APPROVED' ? new Date() : null,
      schedules: { create: [{ dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:00' }] },
    },
  });
  return activity.id;
}

beforeEach(async () => {
  // Child tables first, because of the foreign keys.
  await prisma.interest.deleteMany();
  await prisma.savedActivity.deleteMany();
  await prisma.child.deleteMany();
  await prisma.parent.deleteMany();
  await prisma.costItem.deleteMany();
  await prisma.activitySchedule.deleteMany();
  await prisma.activity.deleteMany();
  await prisma.clubRepresentative.deleteMany();
  await prisma.sportsClub.deleteMany();
  await prisma.sport.deleteMany();
  await prisma.administrator.deleteMany();

  const sportId = (await prisma.sport.create({ data: { name: 'Voetbal' } })).id;
  const club = await createClub('OwnClub');
  const otherClub = await createClub('OtherClub');
  clubToken = club.token;
  otherClubToken = otherClub.token;
  activityId = await createActivity(club.clubId, sportId, 'Voetbaltraining O10');
  pendingActivityId = await createActivity(club.clubId, sportId, 'Nog niet goedgekeurd', 'PENDING');
  otherClubActivityId = await createActivity(otherClub.clubId, sportId, 'Judoles');

  const parent = await prisma.parent.create({
    data: { email: 'ouder@example.nl', passwordHash: 'not-used' },
  });
  const otherParent = await prisma.parent.create({
    data: { email: 'andere-ouder@example.nl', passwordHash: 'not-used' },
  });
  parentId = parent.id;
  otherParentId = otherParent.id;
  childId = (await prisma.child.create({ data: { parentId, name: 'Sam', birthYear: 2017 } })).id;
  otherChildId = (await prisma.child.create({ data: { parentId: otherParentId, birthYear: 2016 } }))
    .id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/parents/:parentId/interests', () => {
  it('saves the interest for a child, as NEW, with the full activity', async () => {
    const res = await request(app).post(interestsUrl()).send({ activityId, childId });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(Number),
      status: 'NEW',
      createdAt: expect.any(String),
      activity: expect.objectContaining({ id: activityId, name: 'Voetbaltraining O10' }),
      child: { id: childId, name: 'Sam', birthYear: 2017 },
    });
    expect(res.body.activity.schedules).toHaveLength(1);
  });

  it('saves the interest without a child', async () => {
    const created = await showInterest({ activityId });

    expect(created.child).toBeNull();
  });

  it('ignores a status in the body: a new interest is always NEW', async () => {
    const created = await showInterest({ activityId, status: 'TRIAL_ARRANGED' });

    expect(created.status).toBe('NEW');
  });

  it.each([
    ['with a child', () => ({ activityId, childId })],
    ['without a child', () => ({ activityId })],
  ])('returns 409 for the same interest twice, %s', async (_case, body) => {
    await showInterest(body());

    const res = await request(app).post(interestsUrl()).send(body());

    expect(res.status).toBe(409);
    expect(await prisma.interest.count()).toBe(1);
  });

  it('allows the same activity for another child, and once without a child', async () => {
    const secondChild = await prisma.child.create({ data: { parentId, birthYear: 2015 } });

    await showInterest({ activityId, childId });
    await showInterest({ activityId, childId: secondChild.id });
    await showInterest({ activityId, childId: null });

    expect(await prisma.interest.count()).toBe(3);
  });

  it('returns 404 for an activity that parents cannot see yet', async () => {
    const res = await request(app).post(interestsUrl()).send({ activityId: pendingActivityId });

    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Activity not found');
  });

  it('returns 404 for an unknown activity', async () => {
    const res = await request(app).post(interestsUrl()).send({ activityId: 999999 });

    expect(res.status).toBe(404);
  });

  it("returns 404 for another parent's child and saves nothing", async () => {
    const res = await request(app).post(interestsUrl()).send({ activityId, childId: otherChildId });

    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Child not found');
    expect(await prisma.interest.count()).toBe(0);
  });

  it('returns 404 for an unknown parent', async () => {
    const res = await request(app).post(interestsUrl(999999)).send({ activityId });

    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Parent not found');
  });

  it.each([
    ['a missing activityId', {}, 'activityId'],
    ['an activityId that is text', { activityId: 'abc' }, 'activityId'],
    ['a negative childId', { activityId: 1, childId: -1 }, 'childId'],
  ])('returns 400 for %s', async (_case, body, field) => {
    const res = await request(app).post(interestsUrl()).send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
  });

  it('returns 400 for an invalid parent id', async () => {
    expect(
      (await request(app).post('/api/parents/abc/interests').send({ activityId })).status,
    ).toBe(400);
  });
});

describe('GET /api/parents/:parentId/interests', () => {
  it("lists only this parent's interests, newest first", async () => {
    const first = await showInterest({ activityId });
    const second = await showInterest({ activityId: otherClubActivityId, childId });
    await showInterest({ activityId }, otherParentId);

    const res = await request(app).get(interestsUrl());

    expect(res.status).toBe(200);
    expect(res.body.data.map((i: { id: number }) => i.id)).toEqual([second.id, first.id]);
  });

  it('returns 404 for an unknown parent', async () => {
    expect((await request(app).get(interestsUrl(999999))).status).toBe(404);
  });
});

describe('DELETE /api/parents/:parentId/interests/:id', () => {
  it('withdraws the interest, so the club no longer sees it', async () => {
    const created = await showInterest({ activityId });

    const res = await request(app).delete(`${interestsUrl()}/${created.id}`);

    expect(res.status).toBe(204);
    expect((await clubGet('/api/interests')).body.data).toEqual([]);
  });

  it("returns 404 for another parent's interest and keeps it", async () => {
    const created = await showInterest({ activityId }, otherParentId);

    const res = await request(app).delete(`${interestsUrl()}/${created.id}`);

    expect(res.status).toBe(404);
    expect(await prisma.interest.count()).toBe(1);
  });

  it('returns 404 for an unknown id', async () => {
    expect((await request(app).delete(`${interestsUrl()}/999999`)).status).toBe(404);
  });
});

describe('GET /api/interests (club)', () => {
  it("lists the interests in the club's own activities with only the contact details", async () => {
    const created = await showInterest({ activityId, childId });
    await showInterest({ activityId: otherClubActivityId });

    const res = await clubGet('/api/interests');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: [
        {
          id: created.id,
          status: 'NEW',
          createdAt: expect.any(String),
          activity: { id: activityId, name: 'Voetbaltraining O10' },
          parent: { email: 'ouder@example.nl' },
          child: { name: 'Sam', birthYear: 2017 },
        },
      ],
      pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });
  });

  it('filters on status and activity, and paginates', async () => {
    const contacted = await showInterest({ activityId });
    await showInterest({ activityId, childId });
    await showInterest({ activityId }, otherParentId);
    await setStatus(contacted.id, 'CONTACTED');

    const byStatus = await clubGet('/api/interests?status=CONTACTED');
    const byActivity = await clubGet(`/api/interests?activityId=${otherClubActivityId}`);
    const page = await clubGet('/api/interests?page=2&pageSize=2');

    expect(byStatus.body.data.map((i: { id: number }) => i.id)).toEqual([contacted.id]);
    expect(byActivity.body.data).toEqual([]);
    expect(page.body.data).toHaveLength(1);
    expect(page.body.pagination).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
  });

  it('returns 400 for an unknown status', async () => {
    expect((await clubGet('/api/interests?status=MAYBE')).status).toBe(400);
  });

  it('returns 401 without a token', async () => {
    expect((await request(app).get('/api/interests')).status).toBe(401);
  });

  it("returns 401 for an administrator's token", async () => {
    const administrator = await prisma.administrator.create({
      data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash: 'not-used' },
    });

    const res = await clubGet('/api/interests', createAdministratorToken(administrator.id));

    expect(res.status).toBe(401);
  });
});

describe('PUT /api/interests/:id/status (club)', () => {
  it('changes the status', async () => {
    const created = await showInterest({ activityId, childId });

    const res = await setStatus(created.id, 'TRIAL_ARRANGED');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: created.id, status: 'TRIAL_ARRANGED' });
    expect((await request(app).get(interestsUrl())).body.data[0].status).toBe('TRIAL_ARRANGED');
  });

  it("returns 404 for an interest in another club's activity and changes nothing", async () => {
    const created = await showInterest({ activityId });

    const res = await setStatus(created.id, 'NOT_A_MATCH', otherClubToken);

    expect(res.status).toBe(404);
    expect((await prisma.interest.findUniqueOrThrow({ where: { id: created.id } })).status).toBe(
      'NEW',
    );
  });

  it('returns 400 for an unknown status', async () => {
    const created = await showInterest({ activityId });

    expect((await setStatus(created.id, 'MAYBE')).status).toBe(400);
  });

  it('returns 404 for an unknown id', async () => {
    expect((await setStatus(999999, 'CONTACTED')).status).toBe(404);
  });

  it('returns 401 without a token', async () => {
    const created = await showInterest({ activityId });

    const res = await request(app)
      .put(`/api/interests/${created.id}/status`)
      .send({ status: 'CONTACTED' });

    expect(res.status).toBe(401);
  });
});

describe('deleting related data', () => {
  it.each([
    ['the child', () => prisma.child.delete({ where: { id: childId } })],
    ['the parent', () => prisma.parent.delete({ where: { id: parentId } })],
    ['the activity', () => prisma.activity.delete({ where: { id: activityId } })],
  ])('deleting %s deletes the interest', async (_case, remove) => {
    await showInterest({ activityId, childId });

    await remove();

    expect(await prisma.interest.count()).toBe(0);
  });
});
