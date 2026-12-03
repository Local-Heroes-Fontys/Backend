import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import { createParentToken, createRepresentativeToken } from '../src/services/auth.service';
import { as } from './helpers/api';

// Tests for the parent's contact details (/api/me/profile and sign-up):
// - name and phone are optional; blank becomes null; PUT replaces both
// - they can be given at sign-up and are part of the account in /api/auth/me
// - an invalid phone number or name gives 400 and changes nothing
// - only the logged-in parent's own profile; no token or another role's token gives 401
//
// Uses the real test database (local_heroes_test). The tables are emptied before each test.

const PROFILE = '/api/me/profile';
let parentId: number;
let parentToken: string;

beforeEach(async () => {
  await prisma.interest.deleteMany();
  await prisma.savedActivity.deleteMany();
  await prisma.childFavouriteSport.deleteMany();
  await prisma.child.deleteMany();
  await prisma.parent.deleteMany();

  const parent = await prisma.parent.create({
    data: { email: 'ouder@example.com', passwordHash: 'not-used-here' },
  });
  parentId = parent.id;
  parentToken = createParentToken(parent.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/me/profile', () => {
  it("returns the parent's own contact details, null when not shared", async () => {
    const res = await as(parentToken).get(PROFILE);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: parentId, email: 'ouder@example.com', name: null, phone: null });
  });

  it("returns 401 without a token or with a club representative's token", async () => {
    expect((await request(app).get(PROFILE)).status).toBe(401);
    expect((await as(createRepresentativeToken(parentId)).get(PROFILE)).status).toBe(401);
  });
});

describe('PUT /api/me/profile', () => {
  it('saves the name and phone, trimmed, and shows them in /api/auth/me', async () => {
    const res = await as(parentToken)
      .put(PROFILE)
      .send({ name: ' Robin de Vries ', phone: ' 06 1234 5678 ' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Robin de Vries', phone: '06 1234 5678' });
    expect((await as(parentToken).get('/api/auth/me')).body).toMatchObject({
      role: 'parent',
      name: 'Robin de Vries',
      phone: '06 1234 5678',
    });
  });

  it('clears a field that is left out or blank', async () => {
    await as(parentToken).put(PROFILE).send({ name: 'Robin', phone: '06 1234 5678' });

    const res = await as(parentToken).put(PROFILE).send({ name: '  ' });

    expect(res.body).toMatchObject({ name: null, phone: null });
  });

  it('ignores an email or id in the body', async () => {
    await as(parentToken).put(PROFILE).send({ name: 'Robin', email: 'ander@example.com', id: 999 });

    expect(await prisma.parent.findUniqueOrThrow({ where: { id: parentId } })).toMatchObject({
      email: 'ouder@example.com',
      name: 'Robin',
    });
  });

  it.each([
    ['a phone number with letters', { phone: 'bel mij' }, 'phone'],
    ['a too short name', { name: 'R' }, 'name'],
    ['a too long name', { name: 'a'.repeat(101) }, 'name'],
  ])('returns 400 for %s and changes nothing', async (_case, body, field) => {
    const res = await as(parentToken).put(PROFILE).send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toEqual([field]);
    expect((await prisma.parent.findUniqueOrThrow({ where: { id: parentId } })).name).toBeNull();
  });
});

describe('sign-up with contact details', () => {
  it('saves the optional name and phone', async () => {
    const res = await request(app).post('/api/auth/parents/signup').send({
      email: 'nieuw@example.com',
      password: 'een-goed-wachtwoord',
      name: 'Kim Jansen',
      phone: '040 765 4321',
    });

    expect(res.status).toBe(201);
    expect(res.body.account).toMatchObject({ name: 'Kim Jansen', phone: '040 765 4321' });
  });

  it('returns 400 for an invalid phone number and creates no account', async () => {
    const res = await request(app).post('/api/auth/parents/signup').send({
      email: 'nieuw@example.com',
      password: 'een-goed-wachtwoord',
      phone: '12',
    });

    expect(res.status).toBe(400);
    expect(await prisma.parent.count({ where: { email: 'nieuw@example.com' } })).toBe(0);
  });
});
