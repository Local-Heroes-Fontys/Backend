import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import { createParentToken } from '../src/services/auth.service';
import { as } from './helpers/api';

// Tests for the saved activity routes (/api/me/children/:childId/saved-activities):
// - a child can save an activity once (201); saving again (200) or at the same moment keeps one
//   entry
// - an activity that does not exist or that parents can't see (pending) gives 404, and so does
//   removing one that was not saved
// - an unknown child or a child of another parent gives 404; no parent token 401; an invalid id 400
// - the list only shows the activities of that child that parents may see, newest first, with the
//   full activity; an activity that goes back to PENDING (changed by the club) is left out
// - deleting the child or the activity deletes the saved entry
//
// Uses the real test database (local_heroes_test). The tables are emptied before each test.

let parentId: number;
let otherParentId: number;
let childId: number;
let otherChildId: number;
let activityId: number;
let otherActivityId: number;

function savedUrl(child = childId) {
  return `/api/me/children/${child}/saved-activities`;
}

/** Requests as the given parent (by default the main test parent). */
function api(parent = parentId) {
  return as(createParentToken(parent));
}

interface SavedActivityBody {
  savedAt: string;
  activity: { id: number; name: string };
}

async function save(activity: number, child = childId, parent = parentId) {
  const res = await api(parent).put(`${savedUrl(child)}/${activity}`);
  expect([200, 201]).toContain(res.status);
  return res.body as SavedActivityBody;
}

async function list(child = childId) {
  const res = await api().get(savedUrl(child));
  expect(res.status).toBe(200);
  return res.body.data as SavedActivityBody[];
}

// The ids of the saved activities, in the order of the list.
async function listIds(child = childId) {
  return (await list(child)).map((saved) => saved.activity.id);
}

// APPROVED, so parents can see it (tests/admin.test.ts covers the reviewing).
async function createActivity(clubId: number, sportId: number, name: string) {
  const activity = await prisma.activity.create({
    data: {
      approvalStatus: 'APPROVED',
      reviewedAt: new Date(),
      name,
      description: 'Wekelijkse training voor kinderen.',
      sportId,
      clubId,
      minAge: 6,
      maxAge: 12,
      locationType: 'OUTDOOR',
      location: 'Sportpark Eindhoven Noord',
      schedules: { create: [{ dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:00' }] },
    },
  });
  return activity.id;
}

beforeEach(async () => {
  // Children first, because of the foreign keys.
  await prisma.savedActivity.deleteMany();
  await prisma.childFavouriteSport.deleteMany();
  await prisma.child.deleteMany();
  await prisma.parent.deleteMany();
  await prisma.costItem.deleteMany();
  await prisma.activitySchedule.deleteMany();
  await prisma.activity.deleteMany();
  await prisma.clubRepresentative.deleteMany();
  await prisma.sportsClub.deleteMany();
  await prisma.sport.deleteMany();

  const sport = await prisma.sport.create({ data: { name: 'Voetbal' } });
  const club = await prisma.sportsClub.create({
    data: {
      name: 'Club',
      address: 'Teststraat 1, Eindhoven',
      approvalStatus: 'APPROVED',
      reviewedAt: new Date(),
    },
  });
  activityId = await createActivity(club.id, sport.id, 'Voetbaltraining');
  otherActivityId = await createActivity(club.id, sport.id, 'Keeperstraining');

  const parent = await prisma.parent.create({
    data: {
      email: 'ouder@example.com',
      passwordHash: 'not-used-here',
      children: { create: [{ birthYear: 2016 }, { birthYear: 2018 }] },
    },
    include: { children: { orderBy: { id: 'asc' } } },
  });
  const other = await prisma.parent.create({
    data: { email: 'andere@example.com', passwordHash: 'not-used-here' },
  });
  parentId = parent.id;
  otherParentId = other.id;
  [childId, otherChildId] = parent.children.map((child) => child.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('PUT .../saved-activities/:activityId', () => {
  it('saves the activity for the child and returns 201 with the full activity', async () => {
    const res = await api().put(`${savedUrl()}/${activityId}`);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      activity: { id: activityId, name: 'Voetbaltraining', sport: { name: 'Voetbal' } },
    });
    expect(new Date(res.body.savedAt).toISOString()).toBe(res.body.savedAt);
    expect(await prisma.savedActivity.count({ where: { childId, activityId } })).toBe(1);
  });

  it('returns 200, one entry and the first savedAt when saving twice', async () => {
    const first = await api().put(`${savedUrl()}/${activityId}`);
    const second = await api().put(`${savedUrl()}/${activityId}`);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(await prisma.savedActivity.count()).toBe(1);
  });

  it('keeps one entry when the same activity is saved twice at the same moment', async () => {
    const results = await Promise.all([save(activityId), save(activityId)]);

    expect(results[1]).toEqual(results[0]);
    expect(await prisma.savedActivity.count()).toBe(1);
  });

  it('returns 404 for an activity that does not exist', async () => {
    const res = await api().put(`${savedUrl()}/${otherActivityId + 1000}`);

    expect(res.status).toBe(404);
    expect(await prisma.savedActivity.count()).toBe(0);
  });

  it('returns 404 for a child that does not exist', async () => {
    const res = await api().put(`${savedUrl(otherChildId + 1000)}/${activityId}`);

    expect(res.status).toBe(404);
    expect(await prisma.savedActivity.count()).toBe(0);
  });

  it('returns 404 for a child of another parent', async () => {
    const res = await api(otherParentId).put(`${savedUrl(childId)}/${activityId}`);

    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Child not found');
    expect(await prisma.savedActivity.count()).toBe(0);
  });

  it('returns 404 for an activity that parents cannot see yet', async () => {
    await prisma.activity.update({
      where: { id: activityId },
      data: { approvalStatus: 'PENDING', reviewedAt: null },
    });

    const res = await api().put(`${savedUrl()}/${activityId}`);

    expect(res.status).toBe(404);
    expect(await prisma.savedActivity.count()).toBe(0);
  });

  it('returns 401 without a token', async () => {
    const res = await request(app).put(`${savedUrl()}/${activityId}`);

    expect(res.status).toBe(401);
    expect(await prisma.savedActivity.count()).toBe(0);
  });

  it('returns 400 for an invalid id in the URL', async () => {
    const res = await api().put(`${savedUrl()}/abc`);

    expect(res.status).toBe(400);
  });
});

describe('DELETE .../saved-activities/:activityId', () => {
  it('removes only that saved activity', async () => {
    await save(activityId);
    await save(otherActivityId);

    const res = await api().delete(`${savedUrl()}/${activityId}`);

    expect(res.status).toBe(204);
    expect(await listIds()).toEqual([otherActivityId]);
  });

  it('returns 404 when the activity was not saved for this child', async () => {
    await save(activityId, otherChildId);

    const res = await api().delete(`${savedUrl()}/${activityId}`);

    expect(res.status).toBe(404);
    expect(await prisma.savedActivity.count()).toBe(1);
  });

  it('returns 404 for a child of another parent and removes nothing', async () => {
    await save(activityId);

    const res = await api(otherParentId).delete(`${savedUrl(childId)}/${activityId}`);

    expect(res.status).toBe(404);
    expect(await prisma.savedActivity.count()).toBe(1);
  });
});

describe('GET .../saved-activities', () => {
  it('lists only the activities of that child, newest first', async () => {
    await prisma.savedActivity.createMany({
      data: [
        { childId, activityId, savedAt: new Date('2026-01-01T10:00:00Z') },
        { childId, activityId: otherActivityId, savedAt: new Date('2026-02-01T10:00:00Z') },
        { childId: otherChildId, activityId, savedAt: new Date('2026-03-01T10:00:00Z') },
      ],
    });

    const saved = await list();
    expect(saved.map((item) => [item.activity.id, item.savedAt])).toEqual([
      [otherActivityId, '2026-02-01T10:00:00.000Z'],
      [activityId, '2026-01-01T10:00:00.000Z'],
    ]);
    expect(saved[0].activity).toMatchObject({
      name: 'Keeperstraining',
      sport: { name: 'Voetbal' },
    });
  });

  it('leaves out an activity that is being reviewed again, until it is approved', async () => {
    await save(activityId);
    await save(otherActivityId);
    // Like a club changing the activity: it goes back to PENDING (see activities.repository.ts).
    await prisma.activity.update({
      where: { id: activityId },
      data: { approvalStatus: 'PENDING', reviewedAt: null },
    });

    expect(await listIds()).toEqual([otherActivityId]);
    // Still saved: it comes back once an administrator approves the change.
    expect(await prisma.savedActivity.count()).toBe(2);
  });

  it('returns an empty list when nothing is saved', async () => {
    expect(await list()).toEqual([]);
  });

  it('returns 404 for a child of another parent', async () => {
    const res = await api(otherParentId).get(savedUrl(childId));

    expect(res.status).toBe(404);
  });
});

describe('deleting', () => {
  it('a child also deletes their saved activities', async () => {
    await save(activityId);
    await save(activityId, otherChildId);

    await prisma.child.delete({ where: { id: childId } });

    expect(await prisma.savedActivity.findMany({ select: { childId: true } })).toEqual([
      { childId: otherChildId },
    ]);
  });

  it('an activity also deletes it from the saved activities', async () => {
    await save(activityId);
    await save(otherActivityId);

    await prisma.activity.delete({ where: { id: activityId } });

    expect(await listIds()).toEqual([otherActivityId]);
  });
});
