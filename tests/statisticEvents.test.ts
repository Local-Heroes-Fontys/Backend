import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import {
  createAdministratorToken,
  createParentToken,
  createRepresentativeToken,
} from '../src/services/auth.service';
import { childAge } from '../src/services/children.service';
import { insertActivity } from './helpers/activities';
import { as } from './helpers/api';

// Tests for recording events for the statistics (POST /api/statistics/events):
// - every event type is stored with only its own fields, and never with an account, a child or
//   anything else about a person
// - visitors and parents are counted; club representatives, administrators and known robots are
//   ignored (201 with recorded: 0)
// - the club and sport come from the database, never from the request
// - an activity parents can't see is a 404 (detail view, contact click) or skipped (impressions)
// - a search for a child stores the child's age, and the same rules as the list (401/404)
// - invalid events are refused (400); the database refuses half events too (CHECK constraints)
// - removing an activity keeps its events in the club's totals
//
// Uses the real test database (local_heroes_test). The tables are emptied before each test.

const URL = '/api/statistics/events';

let sportId: number;
let otherSportId: number;
let clubId: number;
let activityId: number;
let pendingActivityId: number;
let blockedClubActivityId: number;
let fundId: number;
let parentId: number;
let childId: number;
let otherChildId: number;
let representativeToken: string;
let adminToken: string;

function send(body: object) {
  return request(app).post(URL).send(body);
}

function sendAsParent(body: object) {
  return as(createParentToken(parentId)).post(URL).send(body);
}

async function createClub(name: string, blocked = false) {
  const club = await prisma.sportsClub.create({
    data: {
      name,
      address: 'Teststraat 1, Eindhoven',
      approvalStatus: 'APPROVED',
      reviewedAt: new Date(),
      blockedAt: blocked ? new Date() : null,
      representatives: {
        create: { name: 'Rep', email: `rep@${name.toLowerCase()}.nl`, passwordHash: 'not-used' },
      },
    },
    include: { representatives: true },
  });
  return club;
}

async function createActivity(club: number, approvalStatus: 'APPROVED' | 'PENDING') {
  const activity = await insertActivity(club, {
    name: 'Voetbaltraining O10',
    description: 'Wekelijkse training voor kinderen.',
    sportId,
    minAge: 6,
    maxAge: 12,
    locationType: 'OUTDOOR',
    location: 'Sportpark Eindhoven Noord',
    approvalStatus,
    reviewedAt: approvalStatus === 'APPROVED' ? new Date() : null,
  });
  return activity.id;
}

beforeEach(async () => {
  // Child tables first, because of the foreign keys.
  await prisma.statisticEvent.deleteMany();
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
  await prisma.fund.deleteMany();
  await prisma.administrator.deleteMany();

  sportId = (await prisma.sport.create({ data: { name: 'Voetbal' } })).id;
  otherSportId = (await prisma.sport.create({ data: { name: 'Zwemmen' } })).id;
  const club = await createClub('Testclub');
  clubId = club.id;
  representativeToken = createRepresentativeToken(club.representatives[0]!.id);
  activityId = await createActivity(clubId, 'APPROVED');
  pendingActivityId = await createActivity(clubId, 'PENDING');
  blockedClubActivityId = await createActivity(
    (await createClub('Geblokkeerd', true)).id,
    'APPROVED',
  );

  fundId = (
    await prisma.fund.create({
      data: {
        name: 'Testfonds',
        description: 'Een fictief fonds voor de tests.',
        applicant: 'CONTACT_PERSON',
        applicationLink: 'https://example.org/testfonds',
      },
    })
  ).id;

  parentId = (
    await prisma.parent.create({ data: { email: 'ouder@example.nl', passwordHash: 'x' } })
  ).id;
  childId = (
    await prisma.child.create({
      data: {
        parentId,
        name: 'Sam',
        birthYear: 2017,
        birthMonth: 3,
        favouriteSports: { create: { sportId: otherSportId } },
      },
    })
  ).id;
  const otherParent = await prisma.parent.create({
    data: { email: 'andere-ouder@example.nl', passwordHash: 'x' },
  });
  otherChildId = (
    await prisma.child.create({
      data: { parentId: otherParent.id, birthYear: 2016, birthMonth: 5 },
    })
  ).id;

  const administrator = await prisma.administrator.create({
    data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash: 'x' },
  });
  adminToken = createAdministratorToken(administrator.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

/** The stored events without the columns every event has. */
async function storedEvents() {
  const events = await prisma.statisticEvent.findMany({ orderBy: { id: 'asc' } });
  return events.map(({ id: _id, occurredAt: _occurredAt, ...fields }) => fields);
}

const EMPTY = {
  activityId: null,
  clubId: null,
  sportId: null,
  fundId: null,
  age: null,
  resultCount: null,
  byFavouriteSports: null,
  channel: null,
  fromResults: null,
};

describe('POST /api/statistics/events', () => {
  it('stores a visit and a funding information view without anything else, for a visitor', async () => {
    const visit = await send({ type: 'VISIT' });
    const info = await send({ type: 'FUNDING_INFO_VIEW' });

    expect(visit.status).toBe(201);
    expect(visit.body).toEqual({ recorded: 1 });
    expect(info.status).toBe(201);
    expect(await storedEvents()).toEqual([
      { ...EMPTY, type: 'VISIT' },
      { ...EMPTY, type: 'FUNDING_INFO_VIEW' },
    ]);
  });

  it('stores the events of a logged-in parent, without the parent', async () => {
    const res = await sendAsParent({ type: 'VISIT' });

    expect(res.body).toEqual({ recorded: 1 });
    expect(await storedEvents()).toEqual([{ ...EMPTY, type: 'VISIT' }]);
  });

  it('leaves out fields that are not part of the event', async () => {
    await send({ type: 'VISIT', email: 'ouder@example.nl', activityId });

    expect(await storedEvents()).toEqual([{ ...EMPTY, type: 'VISIT' }]);
  });

  it('ignores the events of club representatives and administrators', async () => {
    for (const token of [representativeToken, adminToken]) {
      const res = await as(token)
        .post(URL)
        .send({ type: 'DETAIL_VIEW', activityId, fromResults: true });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({ recorded: 0 });
    }
    expect(await prisma.statisticEvent.count()).toBe(0);
  });

  it('ignores known robots', async () => {
    const res = await send({ type: 'VISIT' }).set(
      'User-Agent',
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    );

    expect(res.body).toEqual({ recorded: 0 });
    expect(await prisma.statisticEvent.count()).toBe(0);
  });

  it('returns 401 for an invalid token, like the other public routes', async () => {
    const res = await as('not-a-token').post(URL).send({ type: 'VISIT' });

    expect(res.status).toBe(401);
  });

  it('returns 400 for an unknown or missing type', async () => {
    for (const body of [{}, { type: 'PAGE_VIEW' }, { type: 'QUESTIONNAIRE_COMPLETED' }]) {
      const res = await send(body);
      expect(res.status).toBe(400);
    }
    expect(await prisma.statisticEvent.count()).toBe(0);
  });
});

describe('SEARCH', () => {
  it('stores the chosen sport, the age and the number of results', async () => {
    const res = await send({ type: 'SEARCH', sportId, age: 8, resultCount: 0 });

    expect(res.status).toBe(201);
    expect(await storedEvents()).toEqual([
      { ...EMPTY, type: 'SEARCH', sportId, age: 8, resultCount: 0, byFavouriteSports: false },
    ]);
  });

  it("stores a child's age, never the child, and whether the favourite sports chose the sports", async () => {
    await sendAsParent({ type: 'SEARCH', childId, resultCount: 3 });
    await sendAsParent({ type: 'SEARCH', childId, sportId, resultCount: 1 });

    const age = childAge({ birthYear: 2017, birthMonth: 3 });
    expect(await storedEvents()).toEqual([
      { ...EMPTY, type: 'SEARCH', age, resultCount: 3, byFavouriteSports: true },
      { ...EMPTY, type: 'SEARCH', sportId, age, resultCount: 1, byFavouriteSports: false },
    ]);
  });

  it("returns 401 for a child without a parent's login, and 404 for another parent's child", async () => {
    const visitor = await send({ type: 'SEARCH', childId, resultCount: 1 });
    const other = await sendAsParent({ type: 'SEARCH', childId: otherChildId, resultCount: 1 });

    expect(visitor.status).toBe(401);
    expect(other.status).toBe(404);
    expect(other.body.error.message).toBe('Child not found');
    expect(await prisma.statisticEvent.count()).toBe(0);
  });

  it('returns 400 without a sport, age or child, with both an age and a child, or for an unknown sport', async () => {
    const bodies = [
      { type: 'SEARCH', resultCount: 1 },
      { type: 'SEARCH', age: 7, childId, resultCount: 1 },
      { type: 'SEARCH', age: 7 },
      { type: 'SEARCH', age: 100, resultCount: 1 },
      { type: 'SEARCH', age: 7, resultCount: -1 },
      { type: 'SEARCH', sportId: 999999, resultCount: 1 },
    ];
    for (const body of bodies) {
      const res = await sendAsParent(body);
      expect(res.status).toBe(400);
    }
    expect(await prisma.statisticEvent.count()).toBe(0);
  });
});

describe('LISTING_IMPRESSION', () => {
  it('stores one event per visible activity, with its club and sport from the database', async () => {
    const res = await send({
      type: 'LISTING_IMPRESSION',
      activityIds: [activityId, pendingActivityId, blockedClubActivityId, 999999, activityId],
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ recorded: 1 });
    expect(await storedEvents()).toEqual([
      { ...EMPTY, type: 'LISTING_IMPRESSION', activityId, clubId, sportId },
    ]);
  });

  it('returns 400 for an empty list or more than one page of activities', async () => {
    const tooMany = Array.from({ length: 51 }, (_, index) => index + 1);
    expect((await send({ type: 'LISTING_IMPRESSION', activityIds: [] })).status).toBe(400);
    expect((await send({ type: 'LISTING_IMPRESSION', activityIds: tooMany })).status).toBe(400);
  });
});

describe('DETAIL_VIEW and CONTACT_CLICK', () => {
  it('stores the activity with its club and sport, ignoring a club sent by the browser', async () => {
    await sendAsParent({ type: 'DETAIL_VIEW', activityId, fromResults: true, clubId: 999 });
    await sendAsParent({ type: 'CONTACT_CLICK', activityId, channel: 'PHONE' });

    expect(await storedEvents()).toEqual([
      { ...EMPTY, type: 'DETAIL_VIEW', activityId, clubId, sportId, fromResults: true },
      { ...EMPTY, type: 'CONTACT_CLICK', activityId, clubId, sportId, channel: 'PHONE' },
    ]);
  });

  it('returns 404 for an activity parents cannot see', async () => {
    for (const id of [pendingActivityId, blockedClubActivityId, 999999]) {
      const view = await sendAsParent({ type: 'DETAIL_VIEW', activityId: id, fromResults: false });
      const click = await sendAsParent({ type: 'CONTACT_CLICK', activityId: id, channel: 'EMAIL' });

      expect(view.status).toBe(404);
      expect(view.body.error.message).toBe('Activity not found');
      expect(click.status).toBe(404);
    }
    expect(await prisma.statisticEvent.count()).toBe(0);
  });

  it('returns 400 for a missing field or an unknown contact channel', async () => {
    expect((await sendAsParent({ type: 'DETAIL_VIEW', activityId })).status).toBe(400);
    expect((await sendAsParent({ type: 'CONTACT_CLICK', activityId, channel: 'FAX' })).status).toBe(
      400,
    );
    expect(
      (await sendAsParent({ type: 'CONTACT_CLICK', activityId: 'abc', channel: 'PHONE' })).status,
    ).toBe(400);
  });

  it("keeps the events in the club's totals when the activity is removed", async () => {
    await sendAsParent({ type: 'DETAIL_VIEW', activityId, fromResults: false });

    await prisma.activity.delete({ where: { id: activityId } });

    expect(await storedEvents()).toEqual([
      { ...EMPTY, type: 'DETAIL_VIEW', activityId: null, clubId, sportId, fromResults: false },
    ]);
  });
});

describe('FUND_LINK_CLICK', () => {
  it('stores the fund', async () => {
    const res = await sendAsParent({ type: 'FUND_LINK_CLICK', fundId });

    expect(res.status).toBe(201);
    expect(await storedEvents()).toEqual([{ ...EMPTY, type: 'FUND_LINK_CLICK', fundId }]);
  });

  it('returns 404 for an unknown fund', async () => {
    const res = await sendAsParent({ type: 'FUND_LINK_CLICK', fundId: 999999 });

    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('Fund not found');
  });
});

describe('the database', () => {
  it('refuses an event with fields of another type (CHECK constraints)', async () => {
    const broken = [
      { type: 'SEARCH' as const },
      { type: 'VISIT' as const, channel: 'PHONE' as const },
      { type: 'VISIT' as const, age: 8 },
      { type: 'CONTACT_CLICK' as const },
      { type: 'DETAIL_VIEW' as const },
    ];
    for (const data of broken) {
      await expect(prisma.statisticEvent.create({ data })).rejects.toThrow();
    }
  });
});
