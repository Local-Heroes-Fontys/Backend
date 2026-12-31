import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { prisma } from '../src/db/prisma';
import type { StatisticEventType } from '../src/generated/prisma/enums';
import type { Prisma } from '../src/generated/prisma/client';
import { app } from '../src/app';
import {
  createAdministratorToken,
  createParentToken,
  createRepresentativeToken,
} from '../src/services/auth.service';
import { insertActivity } from './helpers/activities';
import { as } from './helpers/api';

// Tests for the administrators' statistics (/api/admin/statistics/...):
// - only administrators (401 without a token or with another role's token)
// - `?month=` is validated (400) and can't be a month that hasn't started
// - months start and end at midnight in Amsterdam; a running month ends now and is compared with
//   the same stretch of the month before
// - nothing recorded is null (never 0); a comparison only when the earlier month was recorded fully
// - the overview, demand, clubs, one club, funding and offer numbers
// - the club and demand reports hide numbers from 1 to 4
//
// "Now" is 15 December 2026 (only `Date` is faked). Events are written straight into the database
// with the moment they happened. Uses the real test database (local_heroes_test).

const NOW = new Date('2026-12-15T12:00:00.000Z');
const BASE = '/api/admin/statistics';

let adminToken: string;
let representativeToken: string;
let parentToken: string;
let football: number;
let swimming: number;
let ownClub: number;
let otherClub: number;
let blockedClub: number;
let liveActivity: number;
let pendingActivity: number;
let otherClubActivity: number;
let fundId: number;

function admin(url: string) {
  return as(adminToken).get(url);
}

/** Events of one type at the given moments (UTC), with the same extra fields. */
async function insertEvents(
  type: StatisticEventType,
  moments: string[],
  fields: Omit<Prisma.StatisticEventCreateManyInput, 'type' | 'occurredAt'> = {},
) {
  await prisma.statisticEvent.createMany({
    data: moments.map((moment) => ({ type, occurredAt: new Date(moment), ...fields })),
  });
}

/** `count` events of one type on one moment in November. */
function inNovember(
  type: StatisticEventType,
  count: number,
  fields: Omit<Prisma.StatisticEventCreateManyInput, 'type' | 'occurredAt'> = {},
) {
  return insertEvents(type, Array(count).fill('2026-11-12T10:00:00.000Z'), fields);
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

async function createActivity(
  club: number,
  sportId: number,
  name: string,
  ages: [number, number],
  approvalStatus: 'APPROVED' | 'PENDING' | 'NEEDS_CHANGES' = 'APPROVED',
) {
  const activity = await insertActivity(club, {
    name,
    description: 'Wekelijkse training voor kinderen.',
    sportId,
    minAge: ages[0],
    maxAge: ages[1],
    locationType: 'INDOOR',
    location: 'Sporthal Eindhoven',
    approvalStatus,
    reviewedAt: approvalStatus === 'PENDING' ? null : new Date(),
    reviewNote: approvalStatus === 'NEEDS_CHANGES' ? 'Vul ook de kosten in.' : null,
  });
  return activity.id;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });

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

  football = (await prisma.sport.create({ data: { name: 'Voetbal' } })).id;
  swimming = (await prisma.sport.create({ data: { name: 'Zwemmen' } })).id;

  const own = await createClub('Judoclub Woensel');
  ownClub = own.id;
  representativeToken = createRepresentativeToken(own.representatives[0]!.id);
  otherClub = (await createClub('Zwemclub De Dommel')).id;
  blockedClub = (await createClub('Geblokkeerde club', true)).id;

  liveActivity = await createActivity(ownClub, football, 'Voetbal O10', [6, 12]);
  pendingActivity = await createActivity(ownClub, football, 'Nieuwe training', [6, 12], 'PENDING');
  otherClubActivity = await createActivity(otherClub, swimming, 'Zwemles', [4, 8]);
  await createActivity(blockedClub, football, 'Verborgen', [6, 12]);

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

  // A parent who signed up in November, one in October (blocked now), one in December.
  const november = await prisma.parent.create({
    data: { email: 'nov@example.nl', passwordHash: 'x', createdAt: new Date('2026-11-10') },
  });
  const october = await prisma.parent.create({
    data: {
      email: 'okt@example.nl',
      passwordHash: 'x',
      createdAt: new Date('2026-10-10'),
      blockedAt: new Date(),
    },
  });
  await prisma.parent.create({
    data: { email: 'dec@example.nl', passwordHash: 'x', createdAt: new Date('2026-12-05') },
  });
  parentToken = createParentToken(november.id);
  await prisma.interest.create({
    data: {
      parentId: november.id,
      activityId: liveActivity,
      status: 'TRIAL_ARRANGED',
      createdAt: new Date('2026-11-12'),
    },
  });
  await prisma.interest.create({
    data: {
      parentId: october.id,
      activityId: otherClubActivity,
      createdAt: new Date('2026-10-20'),
    },
  });

  const administrator = await prisma.administrator.create({
    data: { name: 'Beheerder', email: 'beheerder@localheroes.nl', passwordHash: 'x' },
  });
  adminToken = createAdministratorToken(administrator.id);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('access and input', () => {
  const urls = [
    '/overview',
    '/demand',
    '/clubs',
    '/clubs/1',
    '/funding',
    '/offer',
    '/reports/club/1',
    '/reports/demand',
  ];

  it('returns 401 without a token or with the token of a parent or a club', async () => {
    for (const url of urls) {
      expect((await request(app).get(BASE + url)).status).toBe(401);
      expect((await as(parentToken).get(BASE + url)).status).toBe(401);
      expect((await as(representativeToken).get(BASE + url)).status).toBe(401);
    }
  });

  it('returns 400 for a month in another format', async () => {
    for (const month of ['november', '2026-13', '2026-1', '1999-12']) {
      const res = await admin(`${BASE}/overview?month=${month}`);
      expect(res.status).toBe(400);
      expect(res.body.error.details[0].field).toBe('month');
    }
  });

  it('returns 400 for a month that has not started', async () => {
    const res = await admin(`${BASE}/overview?month=2027-01`);

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('This month has not started yet');
  });

  it('returns 404 for an unknown club and 400 for an invalid id', async () => {
    for (const url of ['/clubs', '/reports/club']) {
      const unknown = await admin(`${BASE}${url}/999999`);
      expect(unknown.status).toBe(404);
      expect(unknown.body.error.message).toBe('Club not found');
      expect((await admin(`${BASE}${url}/abc`)).status).toBe(400);
    }
  });
});

describe('GET /api/admin/statistics/overview', () => {
  it('shows "not measured" (null, never 0) before anything was recorded', async () => {
    const res = await admin(`${BASE}/overview?month=2026-11`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      collectedSince: null,
      collection: 'NONE',
      visits: { value: null, previous: null },
      contactClicks: { value: null, previous: null },
      fundLinkClicks: { value: null, previous: null },
      attention: { searchesWithoutResults: null },
      // Accounts and interests are records with their own date: always known.
      newParentAccounts: { value: 1, previous: 1 },
      interests: { value: 1, previous: 1 },
    });
    expect(res.body.weeklyVisits.every((week: { value: null }) => week.value === null)).toBe(true);
  });

  it('counts the month from midnight to midnight in Amsterdam', async () => {
    await insertEvents('VISIT', [
      '2026-10-31T22:59:59.000Z', // 31 October, 23:59:59 in Amsterdam
      '2026-10-31T23:00:00.000Z', // 1 November, 00:00
      '2026-11-15T10:00:00.000Z',
      '2026-11-30T22:59:59.000Z', // 30 November, 23:59:59
      '2026-11-30T23:00:00.000Z', // 1 December, 00:00
    ]);

    const res = await admin(`${BASE}/overview?month=2026-11`);

    expect(res.body.period).toEqual({
      month: '2026-11',
      from: '2026-10-31T23:00:00.000Z',
      to: '2026-11-30T23:00:00.000Z',
      complete: true,
      previous: { from: '2026-09-30T22:00:00.000Z', to: '2026-10-31T23:00:00.000Z' },
    });
    expect(res.body.collectedSince).toBe('2026-10-31T22:59:59.000Z');
    expect(res.body.collection).toBe('FULL');
    // October was only recorded from its last second, so no comparison.
    expect(res.body.visits).toEqual({ value: 3, previous: null });
    expect(res.body.generatedAt).toBe(NOW.toISOString());
  });

  it('compares with the month before once that month was recorded completely', async () => {
    await insertEvents('VISIT', [
      '2026-09-20T10:00:00.000Z',
      '2026-10-10T10:00:00.000Z',
      '2026-11-10T10:00:00.000Z',
      '2026-11-11T10:00:00.000Z',
    ]);

    const res = await admin(`${BASE}/overview?month=2026-11`);

    expect(res.body.visits).toEqual({ value: 2, previous: 1 });
  });

  it('counts a running month until now, compared with as many days of the month before', async () => {
    await insertEvents('VISIT', [
      '2026-10-01T10:00:00.000Z',
      '2026-11-10T10:00:00.000Z', // before 15 November, 13:00: compared
      '2026-11-20T10:00:00.000Z', // later in November: not compared
      '2026-12-02T10:00:00.000Z',
    ]);

    const res = await admin(`${BASE}/overview`);

    expect(res.body.period).toMatchObject({
      month: '2026-12',
      complete: false,
      to: NOW.toISOString(),
      previous: { from: '2026-10-31T23:00:00.000Z', to: '2026-11-15T12:00:00.000Z' },
    });
    expect(res.body.visits).toEqual({ value: 1, previous: 1 });
  });

  it('shows the visits per week, null before recording started', async () => {
    await insertEvents('VISIT', [
      '2026-10-31T10:00:00.000Z', // Saturday, week of 26 October
      '2026-11-01T10:00:00.000Z', // Sunday, the same week
      '2026-11-15T10:00:00.000Z', // Sunday, week of 9 November
      '2026-11-30T20:00:00.000Z', // Monday 30 November, the last (one-day) week
    ]);

    const { body } = await admin(`${BASE}/overview?month=2026-11`);
    const week = (start: string) =>
      body.weeklyVisits.find((w: { weekStart: string }) => w.weekStart === start);

    expect(body.weeklyVisits).toHaveLength(12);
    expect(week('2026-10-19')).toEqual({ weekStart: '2026-10-19', value: null, partial: false });
    expect(week('2026-10-26')).toEqual({ weekStart: '2026-10-26', value: 2, partial: true });
    expect(week('2026-11-02')).toEqual({ weekStart: '2026-11-02', value: 0, partial: false });
    expect(week('2026-11-09')).toEqual({ weekStart: '2026-11-09', value: 1, partial: false });
    expect(week('2026-11-30')).toEqual({ weekStart: '2026-11-30', value: 1, partial: true });
  });

  it('shows accounts, contact, funding, the offer and what needs attention', async () => {
    await insertEvents('VISIT', ['2026-09-01T10:00:00.000Z']);
    await inNovember('CONTACT_CLICK', 3, {
      activityId: liveActivity,
      clubId: ownClub,
      channel: 'PHONE',
    });
    await inNovember('FUND_LINK_CLICK', 2, { fundId });
    await inNovember('SEARCH', 4, { age: 8, resultCount: 0, byFavouriteSports: false });
    await inNovember('SEARCH', 1, { age: 8, resultCount: 3, byFavouriteSports: false });

    const res = await admin(`${BASE}/overview?month=2026-11`);

    expect(res.body).toMatchObject({
      newParentAccounts: { value: 1, previous: 1 },
      // The December account didn't exist yet; the October one is blocked today.
      parentAccounts: { total: 2, blockedNow: 1 },
      contactClicks: { value: 3, previous: 0 },
      interests: { value: 1, previous: 1 },
      fundLinkClicks: { value: 2, previous: 0 },
      // The blocked club's activity and the pending one are not live.
      offerToday: { liveActivities: 2, clubsWithLiveActivity: 2 },
      attention: { searchesWithoutResults: 4, activitiesWaitingForReview: 1 },
    });
  });
});

describe('GET /api/admin/statistics/demand', () => {
  beforeEach(async () => {
    await insertEvents('VISIT', ['2026-09-01T10:00:00.000Z']);
    const search = (fields: Omit<Prisma.StatisticEventCreateManyInput, 'type' | 'occurredAt'>) => ({
      byFavouriteSports: false,
      ...fields,
    });
    await inNovember('SEARCH', 3, search({ sportId: football, age: 8, resultCount: 0 }));
    await inNovember('SEARCH', 2, search({ sportId: football, age: 7, resultCount: 0 }));
    await inNovember('SEARCH', 1, search({ sportId: swimming, age: 15, resultCount: 1 }));
    await inNovember('SEARCH', 1, search({ age: 2, resultCount: 0 }));
    // A child's favourite sports chose the sports: counted, but not in the table of searches.
    await inNovember('SEARCH', 1, search({ age: 5, resultCount: 0, byFavouriteSports: true }));
    await inNovember('SEARCH', 1, search({ sportId: swimming, resultCount: 12 }));
  });

  it('shows the searches, what was searched for and what found nothing', async () => {
    const res = await admin(`${BASE}/demand?month=2026-11`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      searches: { value: 9, previous: 0 },
      searchesWithoutResults: { value: 7, previous: 0 },
      searchesWithFewResults: { value: 1, previous: 0 },
      sports: [
        { sport: { id: football, name: 'Voetbal' }, searches: 5 },
        { sport: { id: swimming, name: 'Zwemmen' }, searches: 2 },
      ],
      ageGroups: [
        { ageGroup: { minAge: 0, maxAge: 3 }, searches: 1 },
        { ageGroup: { minAge: 4, maxAge: 6 }, searches: 1 },
        { ageGroup: { minAge: 7, maxAge: 9 }, searches: 5 },
        { ageGroup: { minAge: 10, maxAge: 12 }, searches: 0 },
        { ageGroup: { minAge: 13, maxAge: null }, searches: 1 },
      ],
      topSearchesWithoutResults: [
        {
          sport: { id: football, name: 'Voetbal' },
          ageGroup: { minAge: 7, maxAge: 9 },
          searches: 5,
          // "Voetbal O10" (6-12) is live today.
          liveActivitiesToday: 1,
        },
        { sport: null, ageGroup: { minAge: 0, maxAge: 3 }, searches: 1, liveActivitiesToday: 0 },
      ],
    });
  });

  it('hides the numbers below 5 in the demand report, and leaves out the small rows', async () => {
    const res = await admin(`${BASE}/reports/demand?month=2026-11`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      searches: 9,
      searchesWithoutResults: 7,
      searchesWithFewResults: 1,
      sports: [
        { sport: { name: 'Voetbal' }, searches: { value: 5, hidden: false } },
        { sport: { name: 'Zwemmen' }, searches: { value: null, hidden: true } },
      ],
    });
    expect(res.body.ageGroups.map((row: { searches: unknown }) => row.searches)).toEqual([
      { value: null, hidden: true },
      { value: null, hidden: true },
      { value: 5, hidden: false },
      { value: 0, hidden: false },
      { value: null, hidden: true },
    ]);
    expect(res.body.topSearchesWithoutResults).toEqual([
      expect.objectContaining({ sport: { id: football, name: 'Voetbal' }, searches: 5 }),
    ]);
  });
});

describe('GET /api/admin/statistics/clubs and /clubs/:id', () => {
  beforeEach(async () => {
    await insertEvents('VISIT', ['2026-09-01T10:00:00.000Z']);
    const own = { activityId: liveActivity, clubId: ownClub, sportId: football };
    await inNovember('LISTING_IMPRESSION', 4, own);
    await inNovember('LISTING_IMPRESSION', 1, {
      activityId: otherClubActivity,
      clubId: otherClub,
      sportId: swimming,
    });
    await inNovember('DETAIL_VIEW', 1, { ...own, fromResults: true });
    await inNovember('DETAIL_VIEW', 1, { ...own, fromResults: false });
    await inNovember('CONTACT_CLICK', 6, { ...own, channel: 'PHONE' });
    await inNovember('CONTACT_CLICK', 2, { ...own, channel: 'EMAIL' });
  });

  it('lists every club, most shown first, with the totals', async () => {
    const res = await admin(`${BASE}/clubs?month=2026-11`);

    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({
      impressions: { value: 5, previous: 0 },
      detailViews: { value: 2, previous: 0 },
      detailViewsFromResults: { value: 1, previous: 0 },
      resultsToDetailsRate: 0.2,
      contactClicks: { value: 8, previous: 0 },
      interests: { value: 1, previous: 1 },
    });
    expect(res.body.data).toEqual([
      {
        club: { id: ownClub, name: 'Judoclub Woensel', blocked: false },
        impressions: 4,
        detailViews: 2,
        contactClicks: 8,
        interests: 1,
      },
      {
        club: { id: otherClub, name: 'Zwemclub De Dommel', blocked: false },
        impressions: 1,
        detailViews: 0,
        contactClicks: 0,
        interests: 0,
      },
      {
        club: { id: blockedClub, name: 'Geblokkeerde club', blocked: true },
        impressions: 0,
        detailViews: 0,
        contactClicks: 0,
        interests: 0,
      },
    ]);
  });

  it("shows one club's numbers per channel, per activity and the interests by status", async () => {
    const res = await admin(`${BASE}/clubs/${ownClub}?month=2026-11`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      club: { id: ownClub, name: 'Judoclub Woensel', blocked: false },
      impressions: { value: 4, previous: 0 },
      detailViews: { value: 2, previous: 0 },
      resultsToDetailsRate: 0.25,
      contactClicks: { value: 8, previous: 0 },
      contactClicksByChannel: [
        { channel: 'PHONE', clicks: 6 },
        { channel: 'EMAIL', clicks: 2 },
      ],
      interests: { value: 1, previous: 0 },
      interestsByStatus: [
        { status: 'NEW', interests: 0 },
        { status: 'CONTACTED', interests: 0 },
        { status: 'TRIAL_ARRANGED', interests: 1 },
        { status: 'NOT_A_MATCH', interests: 0 },
      ],
      activities: [
        {
          activity: { id: liveActivity, name: 'Voetbal O10', live: true },
          impressions: 4,
          detailViews: 2,
          contactClicks: 8,
          interests: 1,
        },
        {
          activity: { id: pendingActivity, name: 'Nieuwe training', live: false },
          impressions: 0,
          detailViews: 0,
          contactClicks: 0,
          interests: 0,
        },
      ],
    });
    expect(res.body.weeklyDetailViews).toContainEqual({
      weekStart: '2026-11-09',
      value: 2,
      partial: false,
    });
  });

  it('hides the numbers below 5 in the club report, also a channel that the total would give away', async () => {
    const res = await admin(`${BASE}/reports/club/${ownClub}?month=2026-11`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      club: { id: ownClub, name: 'Judoclub Woensel' },
      period: { month: '2026-11' },
      impressions: { value: null, hidden: true },
      detailViews: { value: null, hidden: true },
      contactClicks: { value: 8, hidden: false },
      // 6 by phone would show that 2 came by email: both hidden.
      contactClicksByChannel: [
        { channel: 'PHONE', clicks: { value: null, hidden: true } },
        { channel: 'EMAIL', clicks: { value: null, hidden: true } },
      ],
      interests: { value: null, hidden: true },
    });
    expect(res.body.weeklyDetailViews).toContainEqual({
      weekStart: '2026-11-09',
      value: { value: null, hidden: true },
      partial: false,
    });
    // Only the club's own numbers: nothing about other clubs or about families.
    expect(Object.keys(res.body).sort()).toEqual(
      [
        'club',
        'collectedSince',
        'collection',
        'contactClicks',
        'contactClicksByChannel',
        'detailViews',
        'generatedAt',
        'impressions',
        'interests',
        'period',
        'weeklyDetailViews',
      ].sort(),
    );
  });
});

describe('GET /api/admin/statistics/funding', () => {
  it('shows the information views, the clicks per fund and the finished questionnaires', async () => {
    await insertEvents('VISIT', ['2026-09-01T10:00:00.000Z']);
    await inNovember('FUNDING_INFO_VIEW', 3);
    await inNovember('FUND_LINK_CLICK', 2, { fundId });
    await inNovember('QUESTIONNAIRE_COMPLETED', 1);

    const res = await admin(`${BASE}/funding?month=2026-11`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      infoViews: { value: 3, previous: 0 },
      fundLinkClicks: { value: 2, previous: 0 },
      funds: [{ fund: { id: fundId, name: 'Testfonds' }, clicks: 2 }],
      questionnaireCompletions: { value: 1, previous: 0 },
    });
    expect(res.body.weeklyFundLinkClicks).toHaveLength(12);
  });
});

describe('GET /api/admin/statistics/offer', () => {
  it('shows the clubs, the live activities per sport and the review queue, oldest first', async () => {
    await createActivity(otherClub, swimming, 'Moet aangepast', [4, 8], 'NEEDS_CHANGES');
    const later = await createActivity(otherClub, swimming, 'Later ingestuurd', [4, 8], 'PENDING');
    await prisma.activityVersion.updateMany({
      where: { activityId: pendingActivity },
      data: { createdAt: new Date('2026-12-01T10:00:00.000Z') },
    });
    await prisma.activityVersion.updateMany({
      where: { activityId: later },
      data: { createdAt: new Date('2026-12-10T10:00:00.000Z') },
    });

    const res = await admin(`${BASE}/offer`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      generatedAt: NOW.toISOString(),
      clubs: { total: 3, blocked: 1, withLiveActivity: 2 },
      activities: { live: 2, waitingForReview: 2, needsChanges: 1 },
      liveActivitiesBySport: [
        { sport: { id: football, name: 'Voetbal' }, activities: 1 },
        { sport: { id: swimming, name: 'Zwemmen' }, activities: 1 },
      ],
      reviewQueue: [
        {
          activity: { id: pendingActivity, name: 'Nieuwe training' },
          club: { id: ownClub, name: 'Judoclub Woensel' },
          submittedAt: '2026-12-01T10:00:00.000Z',
        },
        {
          activity: { id: later, name: 'Later ingestuurd' },
          club: { id: otherClub, name: 'Zwemclub De Dommel' },
          submittedAt: '2026-12-10T10:00:00.000Z',
        },
      ],
    });
  });
});
