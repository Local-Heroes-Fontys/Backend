import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import {
  createAdministratorToken,
  createParentToken,
  createRepresentativeToken,
} from '../src/services/auth.service';
import { insertActivity } from './helpers/activities';
import { as } from './helpers/api';

// Tests for the sports:
// - everyone can read them (GET /api/sports), sorted by name
// - only administrators add, rename and remove them (/api/admin/sports): 401/403 for others
// - names are unique (409), blank or too short names give 400, unknown ids 404
// - a sport that activities use can't be deleted (409), also when only the approved version behind
//   a change uses it; deleting an unused sport removes it from children's favourites; a new name
//   shows up everywhere at once
//
// Uses the real test database (local_heroes_test). The tables are emptied before each test.

let adminToken: string;
let representativeToken: string;
let parentToken: string;
let clubId: number;
let parentId: number;

beforeEach(async () => {
  await prisma.childFavouriteSport.deleteMany();
  await prisma.child.deleteMany();
  await prisma.parent.deleteMany();
  await prisma.costItem.deleteMany();
  await prisma.activitySchedule.deleteMany();
  await prisma.activityVersion.deleteMany();
  await prisma.activity.deleteMany();
  await prisma.clubRepresentative.deleteMany();
  await prisma.sportsClub.deleteMany();
  await prisma.administrator.deleteMany();
  await prisma.sport.deleteMany();

  const administrator = await prisma.administrator.create({
    data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash: 'not-used' },
  });
  adminToken = createAdministratorToken(administrator.id);

  const club = await prisma.sportsClub.create({
    data: {
      name: 'Testclub',
      address: 'Teststraat 1, Eindhoven',
      approvalStatus: 'APPROVED',
      representatives: {
        create: { name: 'Rep', email: 'rep@testclub.nl', passwordHash: 'not-used' },
      },
    },
    include: { representatives: true },
  });
  clubId = club.id;
  representativeToken = createRepresentativeToken(club.representatives[0]!.id);

  parentId = (
    await prisma.parent.create({ data: { email: 'ouder@example.com', passwordHash: 'not-used' } })
  ).id;
  parentToken = createParentToken(parentId);
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function createSport(name: string) {
  const res = await as(adminToken).post('/api/admin/sports').send({ name });
  expect(res.status).toBe(201);
  return res.body as { id: number; name: string };
}

function createActivity(sportId: number) {
  return insertActivity(clubId, {
    name: 'Training',
    description: 'Training voor beginners.',
    minAge: 6,
    maxAge: 10,
    locationType: 'OUTDOOR',
    location: 'Veld 1',
    sportId,
    approvalStatus: 'APPROVED',
    schedules: { create: { dayOfWeek: 'MONDAY', startTime: '17:00', endTime: '18:00' } },
  });
}

describe('GET /api/sports', () => {
  it('lists the sports sorted by name, without a token', async () => {
    await createSport('Zwemmen');
    await createSport('Atletiek');

    const res = await request(app).get('/api/sports');

    expect(res.status).toBe(200);
    expect(res.body.data.map((sport: { name: string }) => sport.name)).toEqual([
      'Atletiek',
      'Zwemmen',
    ]);
  });
});

describe('POST /api/admin/sports', () => {
  it('adds a sport, with the name trimmed', async () => {
    const res = await as(adminToken).post('/api/admin/sports').send({ name: '  Hockey ' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(Number), name: 'Hockey' });
  });

  it('returns 409 for a name that already exists, also with other casing', async () => {
    await createSport('Hockey');

    const res = await as(adminToken).post('/api/admin/sports').send({ name: 'hockey' });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { message: 'A sport with this name already exists' } });
  });

  it('returns 400 for a missing, blank or too short name', async () => {
    for (const body of [{}, { name: '   ' }, { name: 'a' }, { name: 'x'.repeat(101) }]) {
      const res = await as(adminToken).post('/api/admin/sports').send(body);
      expect(res.status).toBe(400);
    }
    expect(await prisma.sport.count()).toBe(0);
  });

  it('is only for administrators', async () => {
    const body = { name: 'Hockey' };

    expect((await request(app).post('/api/admin/sports').send(body)).status).toBe(401);
    expect((await as(representativeToken).post('/api/admin/sports').send(body)).status).toBe(401);
    expect((await as(parentToken).post('/api/admin/sports').send(body)).status).toBe(401);
    expect(await prisma.sport.count()).toBe(0);
  });
});

describe('PUT /api/admin/sports/:id', () => {
  it("renames a sport, also in activities and children's favourites", async () => {
    const sport = await createSport('Voetbal');
    const activity = await createActivity(sport.id);
    await prisma.child.create({
      data: {
        parentId,
        birthYear: 2017,
        birthMonth: 3,
        favouriteSports: { create: { sportId: sport.id } },
      },
    });

    const res = await as(adminToken)
      .put(`/api/admin/sports/${sport.id}`)
      .send({ name: 'Zaalvoetbal' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: sport.id, name: 'Zaalvoetbal' });
    const details = await as(parentToken).get(`/api/activities/${activity.id}`);
    expect(details.body.sport).toEqual({ id: sport.id, name: 'Zaalvoetbal' });
    const [child] = (await as(parentToken).get('/api/me/children')).body.data;
    expect(child.favouriteSports).toEqual([{ id: sport.id, name: 'Zaalvoetbal' }]);
  });

  it('returns 409 for the name of another sport', async () => {
    await createSport('Voetbal');
    const tennis = await createSport('Tennis');

    const res = await as(adminToken)
      .put(`/api/admin/sports/${tennis.id}`)
      .send({ name: 'Voetbal' });

    expect(res.status).toBe(409);
  });

  it('returns 404 for an unknown sport and 400 for an invalid id', async () => {
    expect(
      (await as(adminToken).put('/api/admin/sports/999999').send({ name: 'Hockey' })).status,
    ).toBe(404);
    expect(
      (await as(adminToken).put('/api/admin/sports/abc').send({ name: 'Hockey' })).status,
    ).toBe(400);
  });

  it('is only for administrators', async () => {
    const sport = await createSport('Voetbal');

    const res = await as(representativeToken)
      .put(`/api/admin/sports/${sport.id}`)
      .send({ name: 'Anders' });

    expect(res.status).toBe(401);
  });
});

describe('DELETE /api/admin/sports/:id', () => {
  it("deletes an unused sport and removes it from children's favourites", async () => {
    const sport = await createSport('Judo');
    const child = await prisma.child.create({
      data: {
        parentId,
        birthYear: 2017,
        birthMonth: 3,
        favouriteSports: { create: { sportId: sport.id } },
      },
    });

    const res = await as(adminToken).delete(`/api/admin/sports/${sport.id}`);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await prisma.sport.count()).toBe(0);
    // The child itself stays; only the favourite is gone.
    expect(await prisma.childFavouriteSport.count({ where: { childId: child.id } })).toBe(0);
    expect(await prisma.child.count()).toBe(1);
  });

  it('returns 409 for a sport that activities use, and keeps it', async () => {
    const sport = await createSport('Voetbal');
    await createActivity(sport.id);

    const res = await as(adminToken).delete(`/api/admin/sports/${sport.id}`);

    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe(
      'This sport is used by activities. Change or delete those activities first.',
    );
    expect(await prisma.sport.count()).toBe(1);
  });

  it('returns 409 for a sport that only the approved version behind a change uses', async () => {
    const voetbal = await createSport('Voetbal');
    const hockey = await createSport('Hockey');
    const { id } = await createActivity(voetbal.id);
    // The club moves the activity to another sport. Until that change is approved, parents still
    // see the approved version, which uses Voetbal.
    const edit = await as(representativeToken)
      .put(`/api/activities/${id}`)
      .send({
        name: 'Training',
        description: 'Training voor beginners.',
        sportId: hockey.id,
        minAge: 6,
        maxAge: 10,
        locationType: 'OUTDOOR',
        location: 'Veld 1',
        schedules: [{ dayOfWeek: 'MONDAY', startTime: '17:00', endTime: '18:00' }],
        costItems: [],
      });
    expect(edit.status).toBe(200);

    const res = await as(adminToken).delete(`/api/admin/sports/${voetbal.id}`);

    expect(res.status).toBe(409);
    expect(await prisma.sport.count()).toBe(2);
  });

  it('returns 404 for an unknown sport', async () => {
    expect((await as(adminToken).delete('/api/admin/sports/999999')).status).toBe(404);
  });

  it('is only for administrators', async () => {
    const sport = await createSport('Voetbal');

    expect((await request(app).delete(`/api/admin/sports/${sport.id}`)).status).toBe(401);
    expect((await as(parentToken).delete(`/api/admin/sports/${sport.id}`)).status).toBe(401);
    expect(await prisma.sport.count()).toBe(1);
  });
});
