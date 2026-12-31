import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import { createAdministratorToken, createRepresentativeToken } from '../src/services/auth.service';
import { verifyPassword } from '../src/services/password.service';
import { insertActivity } from './helpers/activities';
import { as } from './helpers/api';

// Tests for clubs and their representatives:
// - only administrators create clubs (POST /api/admin/clubs): APPROVED at once, with a first
//   representative who gets a temporary password; there is no public sign-up for clubs
// - administrators can add more representatives to a club
// - the public sees only APPROVED clubs
// - a representative reads and changes only their own club (/api/me/club, the club comes from the
//   token; no review needed), sees all its activities, and must first replace a temporary password
//
// Uses the real test database (local_heroes_test), like tests/activities.test.ts.

let administratorId: number;
let adminToken: string;

function clubBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'VV Eindhoven Noord',
    description: 'Voetbalvereniging voor de hele familie.',
    address: 'Sportlaan 10, 5612 AB Eindhoven',
    contactName: 'Jan de Vries',
    contactPhone: '040 765 4321',
    contactEmail: 'info@vveindhovennoord.nl',
    ...overrides,
  };
}

function createBody(
  clubOverrides: Record<string, unknown> = {},
  representativeOverrides: Record<string, unknown> = {},
) {
  return {
    club: clubBody(clubOverrides),
    representative: {
      name: 'Jan de Vries',
      email: 'jan@vveindhovennoord.nl',
      temporaryPassword: 'tijdelijk-wachtwoord',
      ...representativeOverrides,
    },
  };
}

/**
 * Creates a club through the admin endpoint. The returned token belongs to a representative who
 * already replaced the temporary password (written directly), so the club routes can be tested.
 */
async function createClub(
  clubOverrides: Record<string, unknown> = {},
  representativeOverrides: Record<string, unknown> = {},
) {
  const res = await as(adminToken)
    .post('/api/admin/clubs')
    .send(createBody(clubOverrides, representativeOverrides));
  expect(res.status).toBe(201);
  await prisma.clubRepresentative.update({
    where: { id: res.body.representative.id },
    data: { mustChangePassword: false },
  });
  return {
    ...res.body,
    token: createRepresentativeToken(res.body.representative.id),
  } as { club: { id: number; name: string }; representative: { id: number }; token: string };
}

async function setClubStatus(id: number, approvalStatus: 'PENDING' | 'REJECTED') {
  await prisma.sportsClub.update({ where: { id }, data: { approvalStatus, reviewedAt: null } });
}

beforeEach(async () => {
  // Start every test with empty tables. Children first, because of the foreign keys.
  await prisma.costItem.deleteMany();
  await prisma.activitySchedule.deleteMany();
  await prisma.activityVersion.deleteMany();
  await prisma.activity.deleteMany();
  await prisma.clubRepresentative.deleteMany();
  await prisma.sportsClub.deleteMany();
  await prisma.sport.deleteMany();
  await prisma.administrator.deleteMany();

  const administrator = await prisma.administrator.create({
    data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash: 'not-used' },
  });
  administratorId = administrator.id;
  adminToken = createAdministratorToken(administrator.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /api/admin/clubs', () => {
  it('creates an APPROVED club with a representative who must change the password', async () => {
    const res = await as(adminToken).post('/api/admin/clubs').send(createBody());

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      club: { id: expect.any(Number), ...clubBody(), approvalStatus: 'APPROVED', blocked: false },
      representative: {
        id: expect.any(Number),
        name: 'Jan de Vries',
        email: 'jan@vveindhovennoord.nl',
        mustChangePassword: true,
      },
    });
    expect(
      await prisma.sportsClub.findUniqueOrThrow({ where: { id: res.body.club.id } }),
    ).toMatchObject({ reviewedById: administratorId, reviewedAt: expect.any(Date) });
    expect(
      (
        await prisma.clubRepresentative.findUniqueOrThrow({
          where: { id: res.body.representative.id },
        })
      ).clubId,
    ).toBe(res.body.club.id);
  });

  it('is visible to the public at once', async () => {
    const { club } = await createClub();

    expect((await request(app).get(`/api/clubs/${club.id}`)).status).toBe(200);
  });

  it('stores a hash, never the temporary password itself, and never returns it', async () => {
    const res = await as(adminToken).post('/api/admin/clubs').send(createBody());

    const { passwordHash } = await prisma.clubRepresentative.findUniqueOrThrow({
      where: { id: res.body.representative.id },
    });
    // The same format as the parent accounts (see password.service.ts), with any scrypt settings.
    expect(passwordHash).toMatch(/^scrypt\$\d+\$\d+\$\d+\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(await verifyPassword('tijdelijk-wachtwoord', passwordHash)).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain(passwordHash);
  });

  it('ignores an approvalStatus in the body', async () => {
    const { club } = await createClub({ approvalStatus: 'REJECTED' });

    expect(
      (await prisma.sportsClub.findUniqueOrThrow({ where: { id: club.id } })).approvalStatus,
    ).toBe('APPROVED');
  });

  it('allows a club without description or contact details: they are saved as null', async () => {
    const res = await as(adminToken)
      .post('/api/admin/clubs')
      .send({ ...createBody(), club: { name: 'Stille Club', address: 'Sportlaan 1, Eindhoven' } });

    expect(res.status).toBe(201);
    expect(res.body.club).toMatchObject({
      description: null,
      contactName: null,
      contactPhone: null,
      contactEmail: null,
    });
  });

  it('saves empty or blank optional fields as null, not as empty text', async () => {
    const res = await as(adminToken)
      .post('/api/admin/clubs')
      .send(
        createBody({ description: '', contactName: '   ', contactPhone: null, contactEmail: '' }),
      );

    expect(res.status).toBe(201);
    const club = await prisma.sportsClub.findUniqueOrThrow({ where: { id: res.body.club.id } });
    expect(club).toMatchObject({
      description: null,
      contactName: null,
      contactPhone: null,
      contactEmail: null,
    });
  });

  it('lowercases the emails', async () => {
    const res = await as(adminToken)
      .post('/api/admin/clubs')
      .send(createBody({ contactEmail: 'Info@Club.NL' }, { email: ' Jan@Club.NL ' }));

    expect(res.body.club.contactEmail).toBe('info@club.nl');
    expect(res.body.representative.email).toBe('jan@club.nl');
  });

  it('returns 409 when the representative email is taken, and saves no second club', async () => {
    await createClub();

    const res = await as(adminToken)
      .post('/api/admin/clubs')
      .send(createBody({ name: 'Andere club' }, { email: 'JAN@vveindhovennoord.nl' }));

    expect(res.status).toBe(409);
    expect(await prisma.sportsClub.count()).toBe(1);
  });

  it.each([
    ['a too short club name', { club: clubBody({ name: 'A' }) }, 'club.name'],
    [
      'an invalid contact email',
      { club: clubBody({ contactEmail: 'geen-email' }) },
      'club.contactEmail',
    ],
    [
      'an invalid phone number',
      { club: clubBody({ contactPhone: 'bel me' }) },
      'club.contactPhone',
    ],
    ['a too short description', { club: clubBody({ description: 'kort' }) }, 'club.description'],
    [
      'a too short temporary password',
      { representative: { name: 'Jan', email: 'j@c.nl', temporaryPassword: 'kort' } },
      'representative.temporaryPassword',
    ],
    [
      'a temporary password of only spaces',
      { representative: { name: 'Jan', email: 'j@c.nl', temporaryPassword: ' '.repeat(8) } },
      'representative.temporaryPassword',
    ],
    ['a missing representative', { representative: undefined }, 'representative'],
  ])('returns 400 for %s', async (_case, overrides, field) => {
    const res = await as(adminToken)
      .post('/api/admin/clubs')
      .send({ ...createBody(), ...overrides });

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
    expect(await prisma.sportsClub.count()).toBe(0);
  });

  it('returns 401 without a token, and for a representative', async () => {
    const { token } = await createClub();

    const anonymous = await request(app)
      .post('/api/admin/clubs')
      .send(createBody({}, { email: 'a@b.nl' }));
    const representative = await as(token)
      .post('/api/admin/clubs')
      .send(createBody({}, { email: 'a@b.nl' }));

    expect([anonymous.status, representative.status]).toEqual([401, 401]);
    expect(await prisma.sportsClub.count()).toBe(1);
  });

  it('there is no public sign-up for clubs any more', async () => {
    const res = await request(app).post('/api/clubs').send(createBody());

    expect(res.status).toBe(404);
    expect(await prisma.sportsClub.count()).toBe(0);
  });
});

describe('POST /api/admin/clubs/:id/representatives', () => {
  const newRep = { name: 'Piet Jansen', email: 'piet@club.nl', temporaryPassword: 'tijdelijk-123' };

  it('adds a representative with a temporary password', async () => {
    const { club } = await createClub();

    const res = await as(adminToken)
      .post(`/api/admin/clubs/${club.id}/representatives`)
      .send(newRep);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(Number),
      name: 'Piet Jansen',
      email: 'piet@club.nl',
      mustChangePassword: true,
    });
    expect(await prisma.clubRepresentative.count({ where: { clubId: club.id } })).toBe(2);
  });

  it('returns 404 for an unknown club', async () => {
    const res = await as(adminToken).post('/api/admin/clubs/999999/representatives').send(newRep);

    expect(res.status).toBe(404);
  });

  it('returns 409 when the email is taken', async () => {
    const { club } = await createClub();

    const res = await as(adminToken)
      .post(`/api/admin/clubs/${club.id}/representatives`)
      .send({ ...newRep, email: 'jan@vveindhovennoord.nl' });

    expect(res.status).toBe(409);
  });

  it('returns 401 for a representative: a club cannot add accounts itself', async () => {
    const { club, token } = await createClub();

    const res = await as(token).post(`/api/admin/clubs/${club.id}/representatives`).send(newRep);

    expect(res.status).toBe(401);
    expect(await prisma.clubRepresentative.count()).toBe(1);
  });
});

describe('GET /api/clubs', () => {
  it('lists the clubs with pagination and without representatives', async () => {
    for (const [i, name] of ['Een', 'Twee', 'Drie'].entries()) {
      await createClub({ name }, { email: `rep${i}@club.nl` });
    }

    const res = await request(app).get('/api/clubs?page=2&pageSize=2');

    expect(res.status).toBe(200);
    expect(res.body.data.map((c: { name: string }) => c.name)).toEqual(['Drie']);
    expect(res.body.data[0]).not.toHaveProperty('representatives');
    expect(Object.keys(res.body.data[0])).not.toContain('contactPhone');
    expect(res.body.pagination).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
  });

  it('only shows approved clubs', async () => {
    await createClub({ name: 'Goedgekeurd' }, { email: 'a@club.nl' });
    const pending = await createClub({ name: 'Wacht op beoordeling' }, { email: 'b@club.nl' });
    const rejected = await createClub({ name: 'Afgewezen' }, { email: 'c@club.nl' });
    await setClubStatus(pending.club.id, 'PENDING');
    await setClubStatus(rejected.club.id, 'REJECTED');

    const res = await request(app).get('/api/clubs');

    expect(res.body.data.map((c: { name: string }) => c.name)).toEqual(['Goedgekeurd']);
    expect(res.body.pagination.total).toBe(1);
  });
});

describe('GET /api/clubs/:id', () => {
  // Parents reach a club only with "Toon interesse", so the public never gets its contact details.
  it('returns the club without its contact details', async () => {
    const { club } = await createClub();

    const res = await request(app).get(`/api/clubs/${club.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: club.id,
      name: 'VV Eindhoven Noord',
      description: 'Voetbalvereniging voor de hele familie.',
      address: 'Sportlaan 10, 5612 AB Eindhoven',
      approvalStatus: 'APPROVED',
      blocked: false,
    });
  });

  it('returns 404 for a club that is not approved', async () => {
    const { club } = await createClub();
    await setClubStatus(club.id, 'PENDING');

    const res = await request(app).get(`/api/clubs/${club.id}`);

    expect(res.status).toBe(404);
  });

  it('returns 404 for an unknown id', async () => {
    const res = await request(app).get('/api/clubs/999999');

    expect(res.status).toBe(404);
  });
});

describe('GET /api/me/club', () => {
  it('returns the own club, also while it is PENDING', async () => {
    const { club, token } = await createClub();
    await setClubStatus(club.id, 'PENDING');

    const res = await as(token).get('/api/me/club');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...club, approvalStatus: 'PENDING' });
  });

  it('returns 401 without a token, and for an administrator', async () => {
    expect((await request(app).get('/api/me/club')).status).toBe(401);
    expect((await as(adminToken).get('/api/me/club')).status).toBe(401);
  });

  it('returns 403 until the temporary password has been changed', async () => {
    const res = await as(adminToken).post('/api/admin/clubs').send(createBody());
    const token = createRepresentativeToken(res.body.representative.id);

    const own = await as(token).get('/api/me/club');

    expect(own.status).toBe(403);
    expect(own.body.error.message).toBe('Change your temporary password first');
  });
});

describe('PUT /api/me/club', () => {
  it('replaces the details of the own club, visible at once without review', async () => {
    const { club, token } = await createClub();

    const res = await as(token)
      .put('/api/me/club')
      .send(clubBody({ name: 'Nieuwe naam', approvalStatus: 'REJECTED', blocked: true }));

    expect(res.status).toBe(200);
    // The status and blocking in the body are ignored: only an administrator changes them.
    expect(res.body).toEqual({
      id: club.id,
      ...clubBody({ name: 'Nieuwe naam' }),
      approvalStatus: 'APPROVED',
      blocked: false,
    });
    // The review stays as it was: club details don't need a new one.
    expect(await prisma.sportsClub.findUniqueOrThrow({ where: { id: club.id } })).toMatchObject({
      reviewedById: administratorId,
      blockedAt: null,
    });
    expect((await request(app).get(`/api/clubs/${club.id}`)).body.name).toBe('Nieuwe naam');
  });

  it('only ever changes the club of the token', async () => {
    const { club } = await createClub();
    const other = await createClub({ name: 'Andere club' }, { email: 'andere@club.nl' });

    await as(other.token)
      .put('/api/me/club')
      .send(clubBody({ name: 'Overgenomen' }));

    expect((await prisma.sportsClub.findUniqueOrThrow({ where: { id: club.id } })).name).toBe(
      club.name,
    );
  });

  it('clears optional fields that are left out, because PUT replaces all details', async () => {
    const { token } = await createClub();

    const res = await as(token)
      .put('/api/me/club')
      .send({ name: 'VV Eindhoven Noord', address: 'Sportlaan 10, 5612 AB Eindhoven' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ contactName: null, contactPhone: null, contactEmail: null });
  });

  it('returns 401 without a token', async () => {
    const res = await request(app).put('/api/me/club').send(clubBody());

    expect(res.status).toBe(401);
  });

  it('returns 400 for invalid details', async () => {
    const { token } = await createClub();

    const res = await as(token)
      .put('/api/me/club')
      .send(clubBody({ contactPhone: 'x' }));

    expect(res.status).toBe(400);
  });

  it('the old PUT /api/clubs/:id no longer exists', async () => {
    const { club, token } = await createClub();

    const res = await as(token).put(`/api/clubs/${club.id}`).send(clubBody());

    expect(res.status).toBe(404);
  });
});

describe('GET /api/me/club/activities', () => {
  it("lists the own club's activities of every status, or only one status", async () => {
    const { club, token } = await createClub();
    const other = await createClub({ name: 'Andere club' }, { email: 'andere@club.nl' });
    const sport = await prisma.sport.create({ data: { name: 'Voetbal' } });
    const activity = (clubId: number, name: string, approvalStatus: 'PENDING' | 'APPROVED') =>
      insertActivity(clubId, {
        name,
        description: 'Wekelijkse training voor kinderen.',
        sportId: sport.id,
        minAge: 6,
        maxAge: 12,
        locationType: 'OUTDOOR',
        location: 'Sportpark',
        approvalStatus,
        reviewedAt: approvalStatus === 'APPROVED' ? new Date() : null,
      });
    await activity(club.id, 'Goedgekeurd', 'APPROVED');
    await activity(club.id, 'In beoordeling', 'PENDING');
    await activity(other.club.id, 'Van een andere club', 'APPROVED');

    const all = await as(token).get('/api/me/club/activities');
    const pending = await as(token).get('/api/me/club/activities?approvalStatus=PENDING');

    expect(all.status).toBe(200);
    expect(all.body.data.map((a: { name: string }) => a.name)).toEqual([
      'Goedgekeurd',
      'In beoordeling',
    ]);
    expect(pending.body.data.map((a: { name: string }) => a.name)).toEqual(['In beoordeling']);
  });

  it('returns 401 without a token', async () => {
    expect((await request(app).get('/api/me/club/activities')).status).toBe(401);
  });
});

describe('database constraints', () => {
  // Written with Prisma directly, to skip the validator.
  it.each([
    ['a blank name', { name: '   ' }],
    ['a blank address', { address: '' }],
    ['a blank description', { description: ' ' }],
    ['a blank contact name', { contactName: '' }],
    ['a blank contact phone', { contactPhone: '  ' }],
    ['a blank contact email', { contactEmail: '' }],
  ])('rejects %s', async (_case, overrides) => {
    await expect(
      prisma.sportsClub.create({ data: { ...clubBody(), ...overrides } }),
    ).rejects.toThrow();
    expect(await prisma.sportsClub.count()).toBe(0);
  });

  it('accepts null for the optional fields', async () => {
    await prisma.sportsClub.create({
      data: {
        ...clubBody(),
        description: null,
        contactName: null,
        contactPhone: null,
        contactEmail: null,
      },
    });

    expect(await prisma.sportsClub.count()).toBe(1);
  });
});
