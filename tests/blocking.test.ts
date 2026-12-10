import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import {
  createAdministratorToken,
  createParentToken,
  createRepresentativeToken,
} from '../src/services/auth.service';
import { hashPassword } from '../src/services/password.service';
import { insertActivity } from './helpers/activities';
import { as } from './helpers/api';

// Tests for blocking (separate from approving):
// - only administrators block and unblock parents (PUT /api/admin/parents/:id/blocked) and whole
//   clubs (PUT /api/admin/clubs/:id/blocked); administrators can list and search parents
// - a blocked parent can't log in (403 only after the right password), earlier tokens stop working
//   at once, and clubs no longer see their interests
// - a blocked club's representatives can't log in or use their tokens; the club and its activities
//   disappear from the website, also from parents' saved activities
// - unblocking restores everything; nothing is deleted
//
// Uses the real test database (local_heroes_test). The tables are emptied before each test.

const PASSWORD = 'een-goed-wachtwoord';
const BLOCKED = 'This account is blocked. Contact Local Heroes if you think this is a mistake.';

let adminToken: string;
let parentId: number;
let parentToken: string;
let clubId: number;
let repToken: string;
let activityId: number;

function block(type: 'parents' | 'clubs', id: number, blocked = true, token = adminToken) {
  return as(token).put(`/api/admin/${type}/${id}/blocked`).send({ blocked });
}

beforeEach(async () => {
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

  const passwordHash = await hashPassword(PASSWORD);
  const administrator = await prisma.administrator.create({
    data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash },
  });
  adminToken = createAdministratorToken(administrator.id);

  const club = await prisma.sportsClub.create({
    data: {
      name: 'Testclub',
      address: 'Teststraat 1, Eindhoven',
      approvalStatus: 'APPROVED',
      reviewedAt: new Date(),
      representatives: { create: { name: 'Rep', email: 'rep@testclub.nl', passwordHash } },
    },
    include: { representatives: true },
  });
  clubId = club.id;
  repToken = createRepresentativeToken(club.representatives[0]!.id);

  const sport = await prisma.sport.create({ data: { name: 'Voetbal' } });
  activityId = (
    await insertActivity(clubId, {
      name: 'Voetbaltraining',
      description: 'Wekelijkse training voor kinderen.',
      sportId: sport.id,
      minAge: 6,
      maxAge: 12,
      locationType: 'OUTDOOR',
      location: 'Sportpark',
      approvalStatus: 'APPROVED',
      reviewedAt: new Date(),
    })
  ).id;

  const parent = await prisma.parent.create({
    data: {
      email: 'ouder@example.com',
      passwordHash,
      children: { create: { birthYear: 2017 } },
    },
  });
  parentId = parent.id;
  parentToken = createParentToken(parent.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('blocking a parent', () => {
  it('blocks the parent: no login, and earlier tokens stop working at once', async () => {
    const res = await block('parents', parentId);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: parentId,
      email: 'ouder@example.com',
      createdAt: expect.any(String),
      blocked: true,
    });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ouder@example.com', password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.message).toBe(BLOCKED);
    expect((await as(parentToken).get('/api/me/children')).status).toBe(403);
    expect((await as(parentToken).get('/api/auth/me')).status).toBe(403);
  });

  it("doesn't tell a stranger that the account is blocked: a wrong password is still 401", async () => {
    await block('parents', parentId);

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ouder@example.com', password: 'fout-wachtwoord' });

    expect(res.status).toBe(401);
  });

  it("hides a blocked parent's interests from the club, and shows them again after unblocking", async () => {
    await as(parentToken).post('/api/me/interests').send({ activityId });

    await block('parents', parentId);
    const whileBlocked = await as(repToken).get('/api/me/club/interests');
    await block('parents', parentId, false);
    const after = await as(repToken).get('/api/me/club/interests');

    expect(whileBlocked.body.data).toEqual([]);
    expect(after.body.data).toHaveLength(1);
  });

  it('unblocking restores the account; nothing was deleted', async () => {
    await block('parents', parentId);

    const res = await block('parents', parentId, false);

    expect(res.body.blocked).toBe(false);
    expect((await as(parentToken).get('/api/me/children')).body.data).toHaveLength(1);
  });

  it('keeps the first date when a blocked parent is blocked again', async () => {
    await block('parents', parentId);
    const first = (await prisma.parent.findUniqueOrThrow({ where: { id: parentId } })).blockedAt;

    await block('parents', parentId);

    expect((await prisma.parent.findUniqueOrThrow({ where: { id: parentId } })).blockedAt).toEqual(
      first,
    );
  });

  it('returns 404 for an unknown parent', async () => {
    expect((await block('parents', 999999)).status).toBe(404);
  });

  it('returns 400 without a boolean `blocked`', async () => {
    const res = await as(adminToken)
      .put(`/api/admin/parents/${parentId}/blocked`)
      .send({ blocked: 'yes' });

    expect(res.status).toBe(400);
  });

  it('returns 401 for a club representative or a parent: only administrators block', async () => {
    expect((await block('parents', parentId, true, repToken)).status).toBe(401);
    expect((await block('parents', parentId, true, parentToken)).status).toBe(401);
    expect((await prisma.parent.findUniqueOrThrow({ where: { id: parentId } })).blockedAt).toBe(
      null,
    );
  });
});

describe('GET /api/admin/parents', () => {
  it('lists parents without password hashes, searchable on email and blocked', async () => {
    await prisma.parent.create({ data: { email: 'ander@voorbeeld.nl', passwordHash: 'x' } });
    await block('parents', parentId);

    const all = await as(adminToken).get('/api/admin/parents');
    const search = await as(adminToken).get('/api/admin/parents?email=VOORBEELD');
    const blocked = await as(adminToken).get('/api/admin/parents?blocked=true');

    expect(all.status).toBe(200);
    expect(all.body.pagination.total).toBe(2);
    expect(JSON.stringify(all.body)).not.toContain('passwordHash');
    expect(all.body.data[0]).not.toHaveProperty('children');
    expect(search.body.data.map((p: { email: string }) => p.email)).toEqual(['ander@voorbeeld.nl']);
    expect(blocked.body.data.map((p: { id: number }) => p.id)).toEqual([parentId]);
  });

  it('returns 401 for a representative', async () => {
    expect((await as(repToken).get('/api/admin/parents')).status).toBe(401);
  });
});

describe('blocking a club', () => {
  it("blocks the club's representatives: no login, and earlier tokens stop working", async () => {
    const res = await block('clubs', clubId);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: clubId, blocked: true, approvalStatus: 'APPROVED' });
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'rep@testclub.nl', password: PASSWORD });
    expect(login.status).toBe(403);
    expect((await as(repToken).get('/api/me/club')).status).toBe(403);
    expect((await as(repToken).post('/api/activities').send({})).status).toBe(403);
  });

  it('hides the club and its activities from the website', async () => {
    await block('clubs', clubId);

    expect((await request(app).get('/api/clubs')).body.data).toEqual([]);
    expect((await request(app).get(`/api/clubs/${clubId}`)).status).toBe(404);
    expect((await as(parentToken).get('/api/activities')).body.data).toEqual([]);
    expect((await as(parentToken).get(`/api/activities/${activityId}`)).status).toBe(404);
  });

  it("hides its activities from parents' saved activities and refuses new interests", async () => {
    const child = await prisma.child.findFirstOrThrow({ where: { parentId } });
    await as(parentToken).put(`/api/me/children/${child.id}/saved-activities/${activityId}`);

    await block('clubs', clubId);

    expect(
      (await as(parentToken).get(`/api/me/children/${child.id}/saved-activities`)).body.data,
    ).toEqual([]);
    expect((await as(parentToken).post('/api/me/interests').send({ activityId })).status).toBe(404);
  });

  it('administrators still see a blocked club', async () => {
    await block('clubs', clubId);

    const res = await as(adminToken).get(`/api/admin/clubs/${clubId}`);

    expect(res.status).toBe(200);
    expect(res.body.blocked).toBe(true);
  });

  it('unblocking restores the club, its activities and its logins', async () => {
    await block('clubs', clubId);

    await block('clubs', clubId, false);

    expect((await as(parentToken).get(`/api/activities/${activityId}`)).status).toBe(200);
    expect((await as(repToken).get('/api/me/club')).status).toBe(200);
  });

  it('returns 404 for an unknown club', async () => {
    expect((await block('clubs', 999999)).status).toBe(404);
  });

  it('returns 401 for a representative: a club cannot unblock itself', async () => {
    await block('clubs', clubId);

    expect((await block('clubs', clubId, false, repToken)).status).toBe(401);
  });
});
