import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import { createAdministratorToken, createRepresentativeToken } from '../src/services/auth.service';

// Tests for the funds (financial help):
// - everyone can read them (GET /api/funds, GET /api/funds/:id)
// - only administrators add, change and remove them (/api/admin/funds)
// - names are unique (409), links must be web addresses, also in the database itself
//
// Uses the real test database (local_heroes_test). The tables are emptied before each test.
// The fund names and links are fictional.

let adminToken: string;
let representativeToken: string;

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Sportfonds Voorbeeld',
    description: 'Betaalt de contributie voor kinderen uit gezinnen met een laag inkomen.',
    applicant: 'CONTACT_PERSON',
    applicationLink: 'https://example.org/aanvragen',
    ...overrides,
  };
}

function adminSend(method: 'post' | 'put' | 'delete', url: string, body?: object) {
  const req = request(app)[method](url).set('Authorization', `Bearer ${adminToken}`);
  return body ? req.send(body) : req;
}

async function createFund(overrides: Record<string, unknown> = {}) {
  const res = await adminSend('post', '/api/admin/funds', validBody(overrides));
  expect(res.status).toBe(201);
  return res.body as { id: number; name: string };
}

beforeEach(async () => {
  await prisma.fund.deleteMany();
  await prisma.administrator.deleteMany();
  await prisma.clubRepresentative.deleteMany();
  await prisma.costItem.deleteMany();
  await prisma.activitySchedule.deleteMany();
  await prisma.activityVersion.deleteMany();
  await prisma.activity.deleteMany();
  await prisma.sportsClub.deleteMany();

  const administrator = await prisma.administrator.create({
    data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash: 'not-used' },
  });
  adminToken = createAdministratorToken(administrator.id);

  const club = await prisma.sportsClub.create({
    data: {
      name: 'Testclub',
      address: 'Teststraat 1, Eindhoven',
      representatives: {
        create: { name: 'Rep', email: 'rep@testclub.nl', passwordHash: 'not-used' },
      },
    },
    include: { representatives: true },
  });
  representativeToken = createRepresentativeToken(club.representatives[0]!.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/funds', () => {
  it('lists the funds sorted by name, without a token', async () => {
    await createFund({ name: 'Zwemfonds Voorbeeld' });
    await createFund({ name: 'Bijdragefonds Voorbeeld', applicant: 'PARENT_DIGID' });

    const res = await request(app).get('/api/funds');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      {
        id: expect.any(Number),
        name: 'Bijdragefonds Voorbeeld',
        description: validBody().description,
        applicant: 'PARENT_DIGID',
        applicationLink: 'https://example.org/aanvragen',
      },
      expect.objectContaining({ name: 'Zwemfonds Voorbeeld', applicant: 'CONTACT_PERSON' }),
    ]);
  });

  it('returns an empty list when there are no funds', async () => {
    const res = await request(app).get('/api/funds');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: [] });
  });
});

describe('GET /api/funds/:id', () => {
  it('returns the fund', async () => {
    const created = await createFund();

    const res = await request(app).get(`/api/funds/${created.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(created);
  });

  it('returns 404 for an unknown id', async () => {
    expect((await request(app).get('/api/funds/999999')).status).toBe(404);
  });

  it('returns 400 for an invalid id', async () => {
    expect((await request(app).get('/api/funds/abc')).status).toBe(400);
  });
});

describe('POST /api/admin/funds', () => {
  it('creates the fund with trimmed texts', async () => {
    const res = await adminSend(
      'post',
      '/api/admin/funds',
      validBody({ name: '  Sportfonds Voorbeeld  ', applicationLink: ' https://example.org/a ' }),
    );

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(Number),
      name: 'Sportfonds Voorbeeld',
      description: validBody().description,
      applicant: 'CONTACT_PERSON',
      applicationLink: 'https://example.org/a',
    });
    expect(await prisma.fund.count()).toBe(1);
  });

  it('returns 401 without a token', async () => {
    const res = await request(app).post('/api/admin/funds').send(validBody());

    expect(res.status).toBe(401);
    expect(await prisma.fund.count()).toBe(0);
  });

  it("returns 401 for a club representative's token", async () => {
    const res = await request(app)
      .post('/api/admin/funds')
      .set('Authorization', `Bearer ${representativeToken}`)
      .send(validBody());

    expect(res.status).toBe(401);
    expect(await prisma.fund.count()).toBe(0);
  });

  it.each([
    ['a too short name', { name: 'ab' }, 'name'],
    ['a too short description', { description: 'Kort' }, 'description'],
    ['an unknown applicant', { applicant: 'NEIGHBOUR' }, 'applicant'],
    [
      'a link that is not a web address',
      { applicationLink: 'javascript:alert(1)' },
      'applicationLink',
    ],
    ['a link without a scheme', { applicationLink: 'example.org' }, 'applicationLink'],
    [
      'a too long link',
      { applicationLink: `https://example.org/${'a'.repeat(240)}` },
      'applicationLink',
    ],
    ['a missing link', { applicationLink: undefined }, 'applicationLink'],
  ])('returns 400 for %s', async (_case, overrides, field) => {
    const res = await adminSend('post', '/api/admin/funds', validBody(overrides));

    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d: { field: string }) => d.field)).toContain(field);
    expect(await prisma.fund.count()).toBe(0);
  });

  it('returns 409 when the name is taken', async () => {
    await createFund();

    const res = await adminSend('post', '/api/admin/funds', validBody());

    expect(res.status).toBe(409);
    expect(await prisma.fund.count()).toBe(1);
  });
});

describe('PUT /api/admin/funds/:id', () => {
  it('replaces the fund', async () => {
    const created = await createFund();

    const res = await adminSend(
      'put',
      `/api/admin/funds/${created.id}`,
      validBody({ name: 'Nieuwe naam', applicant: 'PARENT_DIGID' }),
    );

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: created.id,
      name: 'Nieuwe naam',
      applicant: 'PARENT_DIGID',
    });
    expect((await request(app).get(`/api/funds/${created.id}`)).body).toEqual(res.body);
  });

  it('allows keeping the same name', async () => {
    const created = await createFund();

    const res = await adminSend('put', `/api/admin/funds/${created.id}`, validBody());

    expect(res.status).toBe(200);
  });

  it("returns 409 for another fund's name and changes nothing", async () => {
    await createFund({ name: 'Eerste fonds' });
    const second = await createFund({ name: 'Tweede fonds' });

    const res = await adminSend(
      'put',
      `/api/admin/funds/${second.id}`,
      validBody({ name: 'Eerste fonds' }),
    );

    expect(res.status).toBe(409);
    expect((await request(app).get(`/api/funds/${second.id}`)).body.name).toBe('Tweede fonds');
  });

  it('returns 404 for an unknown id', async () => {
    expect((await adminSend('put', '/api/admin/funds/999999', validBody())).status).toBe(404);
  });

  it('returns 401 without a token', async () => {
    const created = await createFund();

    const res = await request(app).put(`/api/admin/funds/${created.id}`).send(validBody());

    expect(res.status).toBe(401);
  });
});

describe('DELETE /api/admin/funds/:id', () => {
  it('deletes the fund', async () => {
    const created = await createFund();

    const res = await adminSend('delete', `/api/admin/funds/${created.id}`);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(await prisma.fund.count()).toBe(0);
  });

  it('returns 404 for an unknown id', async () => {
    expect((await adminSend('delete', '/api/admin/funds/999999')).status).toBe(404);
  });

  it("returns 401 for a club representative's token and keeps the fund", async () => {
    const created = await createFund();

    const res = await request(app)
      .delete(`/api/admin/funds/${created.id}`)
      .set('Authorization', `Bearer ${representativeToken}`);

    expect(res.status).toBe(401);
    expect(await prisma.fund.count()).toBe(1);
  });
});

describe('database constraints', () => {
  // The API already validates these; the database must also refuse them when something else
  // writes to the table (seeds, manual SQL).
  it.each([
    ['a blank name', { name: '   ' }],
    ['a blank description', { description: '  ' }],
    ['a link that is not a web address', { applicationLink: 'javascript:alert(1)' }],
  ])('rejects %s', async (_case, overrides) => {
    await expect(
      prisma.fund.create({
        data: {
          name: 'Fonds',
          description: 'Omschrijving.',
          applicant: 'CONTACT_PERSON',
          applicationLink: 'https://example.org',
          ...overrides,
        },
      }),
    ).rejects.toThrow();
    expect(await prisma.fund.count()).toBe(0);
  });
});
