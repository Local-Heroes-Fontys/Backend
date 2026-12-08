import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { env } from '../src/config/env';
import { prisma } from '../src/db/prisma';
import { createParent } from '../src/repositories/parents.repository';
import { createRepresentative } from '../src/repositories/clubRepresentatives.repository';
import {
  createAdministratorToken,
  createParentToken,
  createRepresentativeToken,
} from '../src/services/auth.service';
import { hashPassword, verifyPassword } from '../src/services/password.service';
import { as } from './helpers/api';

// Tests for sign-up, login and passwords (/api/auth):
// - parents sign up themselves (201 with a token); the same email again gives 409; bad input 400
// - one login for every role: the email says which account it is; a wrong password and an unknown
//   email give the same 401
// - one email, one account: an email of any role can't be used for a second account (409), and
//   deleting an account frees its email
// - GET /api/auth/me returns the logged-in account without a password hash
// - PUT /api/auth/password needs the current password; afterwards only the new one works
// - a representative created by an administrator must change the temporary password before
//   anything else (403), and can afterwards
// - an expired, tampered or foreign token gives 401
//
// Uses the real test database (local_heroes_test). The tables are emptied before each test.

const PASSWORD = 'een-goed-wachtwoord';

let representativeId: number;
let administratorId: number;

function signup(body: object) {
  return request(app).post('/api/auth/parents/signup').send(body);
}

function login(body: object) {
  return request(app).post('/api/auth/login').send(body);
}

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

  const passwordHash = await hashPassword(PASSWORD);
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
  representativeId = club.representatives[0]!.id;
  administratorId = (
    await prisma.administrator.create({
      data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash },
    })
  ).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/auth/parents/signup', () => {
  it('creates a parent, logs them in and never returns the password', async () => {
    const res = await signup({ email: '  Ouder@Example.com ', password: 'geheim123' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      token: expect.any(String),
      account: {
        role: 'parent',
        id: expect.any(Number),
        email: 'ouder@example.com',
        name: null,
        phone: null,
      },
    });
    const saved = await prisma.parent.findUniqueOrThrow({ where: { id: res.body.account.id } });
    // Any scrypt settings, so the test keeps passing when they are raised later.
    expect(saved.passwordHash).toMatch(/^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(await verifyPassword('geheim123', saved.passwordHash)).toBe(true);
    // The token works right away.
    expect((await as(res.body.token).get('/api/me/children')).status).toBe(200);
  });

  it('rejects a duplicate email with 409, also with different casing', async () => {
    await signup({ email: 'ouder@example.com', password: 'geheim123' });

    const res = await signup({ email: 'OUDER@example.com', password: 'anderwachtwoord' });

    expect(res.status).toBe(409);
    expect(await prisma.parent.count()).toBe(1);
  });

  it('gives one 201 and one 409 for simultaneous requests with the same email', async () => {
    const body = { email: 'ouder@example.com', password: 'geheim123' };
    const responses = await Promise.all([signup(body), signup(body)]);

    expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
  });

  it.each([
    [
      'an invalid email and a short password',
      { email: 'geen-email', password: '123' },
      ['email', 'password'],
    ],
    [
      'a password of only spaces',
      { email: 'ouder@example.com', password: ' '.repeat(8) },
      ['password'],
    ],
    [
      'a password of 129 characters',
      { email: 'ouder@example.com', password: 'a'.repeat(129) },
      ['password'],
    ],
    [
      'an email of 255 characters',
      { email: `${'b'.repeat(243)}@example.com`, password: 'geheim123' },
      ['email'],
    ],
    ['an empty body', {}, ['email', 'password']],
  ])('returns 400 for %s', async (_case, body, fields) => {
    const res = await signup(body);

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toEqual(
      expect.arrayContaining(fields),
    );
    expect(await prisma.parent.count()).toBe(0);
  });

  // The limits keep the server from hashing huge inputs; 254 is the longest valid email address.
  it('accepts a password of 128 characters and an email of 254 characters', async () => {
    const res = await signup({
      email: `${'a'.repeat(242)}@example.com`,
      password: 'a'.repeat(128),
    });

    expect(res.status).toBe(201);
    expect(res.body.account.email).toHaveLength(254);
  });

  it('the old POST /api/parents no longer exists', async () => {
    const res = await request(app)
      .post('/api/parents')
      .send({ email: 'a@b.nl', password: 'geheim123' });

    expect(res.status).toBe(404);
  });
});

describe('login', () => {
  it('logs a parent in', async () => {
    await signup({ email: 'ouder@example.com', password: 'geheim123' });

    const res = await login({ email: ' OUDER@example.com', password: 'geheim123' });

    expect(res.status).toBe(200);
    expect(res.body.account).toEqual({
      role: 'parent',
      id: expect.any(Number),
      email: 'ouder@example.com',
      name: null,
      phone: null,
    });
    expect((await as(res.body.token).get('/api/me/children')).status).toBe(200);
  });

  it('logs a club representative in', async () => {
    const res = await login({
      email: 'rep@testclub.nl',
      password: PASSWORD,
    });

    expect(res.status).toBe(200);
    expect(res.body.account).toEqual({
      role: 'club_representative',
      id: representativeId,
      name: 'Rep',
      email: 'rep@testclub.nl',
      clubId: expect.any(Number),
      mustChangePassword: false,
    });
    expect((await as(res.body.token).get('/api/me/club')).status).toBe(200);
  });

  it('logs an administrator in', async () => {
    const res = await login({
      email: 'beheerder@localheroes.nl',
      password: PASSWORD,
    });

    expect(res.status).toBe(200);
    expect(res.body.account).toEqual({
      role: 'administrator',
      id: administratorId,
      name: 'Beheerder',
      email: 'beheerder@localheroes.nl',
    });
    expect((await as(res.body.token).get('/api/admin/clubs')).status).toBe(200);
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    const wrong = await login({
      email: 'beheerder@localheroes.nl',
      password: 'fout-wachtwoord',
    });
    const unknown = await login({
      email: 'niemand@localheroes.nl',
      password: PASSWORD,
    });

    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body).toEqual({ error: { message: 'Invalid email or password' } });
    expect(unknown.body).toEqual(wrong.body);
  });

  it('the old login URLs per role no longer exist', async () => {
    const body = { email: 'rep@testclub.nl', password: PASSWORD };

    for (const role of ['parents', 'club-representatives', 'administrators']) {
      expect((await request(app).post(`/api/auth/${role}/login`).send(body)).status).toBe(404);
    }
  });

  it('never returns a password hash', async () => {
    const res = await login({
      email: 'rep@testclub.nl',
      password: PASSWORD,
    });

    expect(JSON.stringify(res.body)).not.toContain('scrypt');
  });

  it('returns 400 without email or password', async () => {
    const res = await login({});

    expect(res.status).toBe(400);
  });
});

describe('one email, one account', () => {
  const EMAIL_TAKEN = { error: { message: 'An account with this email already exists' } };

  it("refuses a parent sign-up with a club representative's or an administrator's email", async () => {
    for (const email of ['rep@testclub.nl', 'BEHEERDER@localheroes.nl']) {
      const res = await signup({ email, password: 'geheim123' });

      expect(res.status).toBe(409);
      expect(res.body).toEqual(EMAIL_TAKEN);
    }
    expect(await prisma.parent.count()).toBe(0);
  });

  it("refuses a new club whose representative has a parent's email", async () => {
    await signup({ email: 'ouder@example.com', password: 'geheim123' });
    const admin = createAdministratorToken(administratorId);

    const res = await as(admin)
      .post('/api/admin/clubs')
      .send({
        club: { name: 'Nieuwe club', address: 'Clubweg 2, Eindhoven' },
        representative: { name: 'Nieuw', email: 'ouder@example.com', temporaryPassword: PASSWORD },
      });

    expect(res.status).toBe(409);
    expect(res.body).toEqual(EMAIL_TAKEN);
    expect(await prisma.sportsClub.count()).toBe(1);
  });

  it("refuses another representative with an administrator's email", async () => {
    const admin = createAdministratorToken(administratorId);
    const clubId = (
      await prisma.clubRepresentative.findUniqueOrThrow({ where: { id: representativeId } })
    ).clubId;

    const res = await as(admin)
      .post(`/api/admin/clubs/${clubId}/representatives`)
      .send({ name: 'Nieuw', email: 'beheerder@localheroes.nl', temporaryPassword: PASSWORD });

    expect(res.status).toBe(409);
    expect(res.body).toEqual(EMAIL_TAKEN);
  });

  it('the database refuses a second account with the same email, also without the check', async () => {
    await signup({ email: 'ouder@example.com', password: 'geheim123' });

    // Straight to the repository, as a request that passed the check at the same moment would.
    const created = await createRepresentative(
      (await prisma.clubRepresentative.findUniqueOrThrow({ where: { id: representativeId } }))
        .clubId,
      { name: 'Nieuw', email: 'ouder@example.com', passwordHash: 'x', mustChangePassword: true },
    );

    expect(created).toBeNull();
  });

  it('logs in with the right role, whichever account has the email', async () => {
    await signup({ email: 'ouder@example.com', password: 'geheim123' });

    const roles = await Promise.all([
      login({ email: 'ouder@example.com', password: 'geheim123' }),
      login({ email: 'rep@testclub.nl', password: PASSWORD }),
      login({ email: 'beheerder@localheroes.nl', password: PASSWORD }),
    ]);

    expect(roles.map((res) => res.body.account.role)).toEqual([
      'parent',
      'club_representative',
      'administrator',
    ]);
  });

  it('frees the email when the account is deleted', async () => {
    const res = await signup({ email: 'ouder@example.com', password: 'geheim123' });
    await prisma.parent.delete({ where: { id: res.body.account.id } });

    expect(await prisma.accountEmail.count({ where: { email: 'ouder@example.com' } })).toBe(0);
    expect((await signup({ email: 'ouder@example.com', password: 'geheim123' })).status).toBe(201);
  });
});

describe('GET /api/auth/me', () => {
  it('returns the logged-in account', async () => {
    const res = await as(createRepresentativeToken(representativeId)).get('/api/auth/me');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: 'club_representative', id: representativeId });
  });

  it('returns 401 without a token', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  it('returns 401 when the account was deleted', async () => {
    const parent = await createParent({ email: 'weg@example.com', passwordHash: 'not-used' });
    const token = createParentToken(parent!.id);
    await prisma.parent.delete({ where: { id: parent!.id } });

    expect((await as(token).get('/api/auth/me')).status).toBe(401);
  });
});

describe('tokens', () => {
  const url = '/api/auth/me';

  it('returns 401 for an expired token', async () => {
    const token = jwt.sign({ role: 'administrator' }, env.JWT_SECRET, {
      subject: String(administratorId),
      expiresIn: -10,
    });

    expect((await as(token).get(url)).status).toBe(401);
  });

  it('returns 401 for a token signed with another secret', async () => {
    const token = jwt.sign({ role: 'administrator' }, 'another-secret-that-is-long-enough-123', {
      subject: String(administratorId),
    });

    expect((await as(token).get(url)).status).toBe(401);
  });

  it('returns 401 for a token with an unknown role', async () => {
    const token = jwt.sign({ role: 'superuser' }, env.JWT_SECRET, { subject: '1' });

    expect((await as(token).get(url)).status).toBe(401);
  });

  it('returns 401 for a token whose role was changed by hand', async () => {
    const parentToken = createParentToken(1);
    const [header, , signature] = parentToken.split('.');
    const payload = Buffer.from(JSON.stringify({ role: 'administrator', sub: '1' })).toString(
      'base64url',
    );

    expect((await as(`${header}.${payload}.${signature}`).get(url)).status).toBe(401);
  });
});

describe('PUT /api/auth/password', () => {
  const repToken = () => createRepresentativeToken(representativeId);

  it('changes the password: afterwards only the new one works', async () => {
    const res = await as(repToken())
      .put('/api/auth/password')
      .send({ currentPassword: PASSWORD, newPassword: 'nieuw-wachtwoord' });

    expect(res.status).toBe(204);
    const body = (password: string) => ({ email: 'rep@testclub.nl', password });
    expect((await login(body(PASSWORD))).status).toBe(401);
    expect((await login(body('nieuw-wachtwoord'))).status).toBe(200);
  });

  it('returns 400 for a wrong current password and changes nothing', async () => {
    const res = await as(repToken())
      .put('/api/auth/password')
      .send({ currentPassword: 'fout-wachtwoord', newPassword: 'nieuw-wachtwoord' });

    expect(res.status).toBe(400);
    expect((await login({ email: 'rep@testclub.nl', password: PASSWORD })).status).toBe(200);
  });

  it.each([
    ['the same password again', PASSWORD],
    ['a too short new password', 'kort'],
  ])('returns 400 for %s', async (_case, newPassword) => {
    const res = await as(repToken())
      .put('/api/auth/password')
      .send({ currentPassword: PASSWORD, newPassword });

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toEqual(['newPassword']);
  });

  it('returns 401 without a token', async () => {
    const res = await request(app)
      .put('/api/auth/password')
      .send({ currentPassword: PASSWORD, newPassword: 'nieuw-wachtwoord' });

    expect(res.status).toBe(401);
  });
});

describe('a representative with a temporary password', () => {
  beforeEach(async () => {
    await prisma.clubRepresentative.update({
      where: { id: representativeId },
      data: { mustChangePassword: true },
    });
  });

  it('can log in, but sees that the password must be changed', async () => {
    const res = await login({
      email: 'rep@testclub.nl',
      password: PASSWORD,
    });

    expect(res.status).toBe(200);
    expect(res.body.account.mustChangePassword).toBe(true);
  });

  it('gets 403 on everything else until the password is changed, and full access after', async () => {
    const token = createRepresentativeToken(representativeId);

    const before = await as(token).get('/api/me/club');
    const change = await as(token)
      .put('/api/auth/password')
      .send({ currentPassword: PASSWORD, newPassword: 'mijn-eigen-wachtwoord' });
    const after = await as(token).get('/api/me/club');

    expect(before.status).toBe(403);
    expect(before.body.error.message).toBe('Change your temporary password first');
    expect(change.status).toBe(204);
    expect(after.status).toBe(200);
    expect((await as(token).get('/api/auth/me')).body.mustChangePassword).toBe(false);
  });

  it('cannot create activities before changing the password', async () => {
    const res = await as(createRepresentativeToken(representativeId))
      .post('/api/activities')
      .send({});

    expect(res.status).toBe(403);
  });
});

describe('createParent', () => {
  it('returns null for a duplicate email', async () => {
    const data = { email: 'ouder@example.com', passwordHash: 'not-used-here' };

    expect(await createParent(data)).not.toBeNull();
    expect(await createParent(data)).toBeNull();
  });
});
