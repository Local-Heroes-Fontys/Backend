import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { ContactChannel, InterestStatus, StatisticEventType } from '../generated/prisma/enums';
import type { DateRange } from '../types/statistics.types';
import { visibleToParentsWhere } from './activities.repository';

// The queries behind the statistics. Counting happens in MySQL (count / groupBy); only the small
// results come back. Every query on events uses the index (type, occurredAt) or
// (clubId, type, occurredAt).

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

/** One event as the service builds it; the server fills in the club and sport. */
export interface StatisticEventData {
  type: StatisticEventType;
  activityId?: number;
  clubId?: number;
  sportId?: number;
  fundId?: number;
  age?: number;
  resultCount?: number;
  byFavouriteSports?: boolean;
  channel?: ContactChannel;
  fromResults?: boolean;
}

/**
 * Stores the events and returns how many. 0 when an activity or fund was removed between the check
 * and the write (P2003, foreign key): an event about something that is gone doesn't matter.
 */
export async function createEvents(events: StatisticEventData[]): Promise<number> {
  if (events.length === 0) return 0;
  try {
    const { count } = await prisma.statisticEvent.createMany({ data: events });
    return count;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') return 0;
    throw err;
  }
}

/** The activities among `ids` that parents may see, with their club and approved sport. */
export function findVisibleActivities(ids: number[]) {
  return prisma.activity.findMany({
    where: { id: { in: ids }, ...visibleToParentsWhere },
    select: { id: true, clubId: true, approvedVersion: { select: { sportId: true } } },
  });
}

// ---------------------------------------------------------------------------
// Counting events
// ---------------------------------------------------------------------------

export interface EventFilter {
  clubId?: number;
  channel?: ContactChannel;
  fromResults?: boolean;
  /** SEARCH: at least and at most this many results. */
  minResults?: number;
  maxResults?: number;
}

function eventWhere(
  type: StatisticEventType,
  { from, to }: DateRange,
  { clubId, channel, fromResults, minResults, maxResults }: EventFilter = {},
): Prisma.StatisticEventWhereInput {
  // Prisma skips a filter whose value is undefined.
  return {
    type,
    occurredAt: { gte: from, lt: to },
    clubId,
    channel,
    fromResults,
    resultCount:
      minResults === undefined && maxResults === undefined
        ? undefined
        : { gte: minResults, lte: maxResults },
  };
}

/** When the first event was recorded; null when there is none yet. */
export async function findFirstEventAt(): Promise<Date | null> {
  const { _min } = await prisma.statisticEvent.aggregate({ _min: { occurredAt: true } });
  return _min.occurredAt;
}

export function countEvents(type: StatisticEventType, range: DateRange, filter?: EventFilter) {
  return prisma.statisticEvent.count({ where: eventWhere(type, range, filter) });
}

/** Turns groupBy rows into "key -> count", leaving out the rows whose key is NULL. */
function toCounts<K>(rows: { key: K | null; count: number }[]): Map<K, number> {
  return new Map(
    rows.filter((row) => row.key !== null).map((row) => [row.key as K, row.count] as const),
  );
}

export async function countEventsPerClub(type: StatisticEventType, range: DateRange) {
  const rows = await prisma.statisticEvent.groupBy({
    by: ['clubId'],
    where: eventWhere(type, range),
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.clubId, count: row._count._all })));
}

export async function countEventsPerActivity(
  type: StatisticEventType,
  range: DateRange,
  clubId: number,
) {
  const rows = await prisma.statisticEvent.groupBy({
    by: ['activityId'],
    where: eventWhere(type, range, { clubId }),
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.activityId, count: row._count._all })));
}

export async function countContactClicksPerChannel(range: DateRange, clubId?: number) {
  const rows = await prisma.statisticEvent.groupBy({
    by: ['channel'],
    where: eventWhere('CONTACT_CLICK', range, { clubId }),
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.channel, count: row._count._all })));
}

export async function countFundLinkClicksPerFund(range: DateRange) {
  const rows = await prisma.statisticEvent.groupBy({
    by: ['fundId'],
    where: eventWhere('FUND_LINK_CLICK', range),
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.fundId, count: row._count._all })));
}

/** D1: searches per sport chosen in the filter (a child's favourite sports are not recorded). */
export async function countSearchesPerSport(range: DateRange) {
  const rows = await prisma.statisticEvent.groupBy({
    by: ['sportId'],
    where: eventWhere('SEARCH', range),
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.sportId, count: row._count._all })));
}

/** D2: searches per age (from the age filter or the child's age). */
export async function countSearchesPerAge(range: DateRange) {
  const rows = await prisma.statisticEvent.groupBy({
    by: ['age'],
    where: eventWhere('SEARCH', range),
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.age, count: row._count._all })));
}

/**
 * D5: searches without a result, per sport and age. Searches whose sports came from a child's
 * favourites are left out: which sports they were isn't recorded, so the row would be wrong.
 */
export async function countSearchesWithoutResults(range: DateRange) {
  const rows = await prisma.statisticEvent.groupBy({
    by: ['sportId', 'age'],
    where: { ...eventWhere('SEARCH', range, { maxResults: 0 }), byFavouriteSports: false },
    _count: { _all: true },
  });
  return rows.map((row) => ({ sportId: row.sportId, age: row.age, searches: row._count._all }));
}

// ---------------------------------------------------------------------------
// Counting records (accounts, interests): they have their own dates
// ---------------------------------------------------------------------------

export function countParentsCreated({ from, to }: DateRange) {
  return prisma.parent.count({ where: { createdAt: { gte: from, lt: to } } });
}

export function countParentsCreatedBefore(moment: Date) {
  return prisma.parent.count({ where: { createdAt: { lt: moment } } });
}

export function countBlockedParentsCreatedBefore(moment: Date) {
  return prisma.parent.count({ where: { createdAt: { lt: moment }, blockedAt: { not: null } } });
}

function interestWhere({ from, to }: DateRange, clubId?: number): Prisma.InterestWhereInput {
  return {
    createdAt: { gte: from, lt: to },
    activity: clubId === undefined ? undefined : { clubId },
  };
}

export function countInterests(range: DateRange, clubId?: number) {
  return prisma.interest.count({ where: interestWhere(range, clubId) });
}

export async function countInterestsPerClub(range: DateRange): Promise<Map<number, number>> {
  // groupBy can't group by a related column (the activity's club), so count per activity first.
  const perActivity = await prisma.interest.groupBy({
    by: ['activityId'],
    where: interestWhere(range),
    _count: { _all: true },
  });
  const activities = await prisma.activity.findMany({
    where: { id: { in: perActivity.map((row) => row.activityId) } },
    select: { id: true, clubId: true },
  });
  const clubOf = new Map(activities.map((activity) => [activity.id, activity.clubId]));
  const perClub = new Map<number, number>();
  for (const row of perActivity) {
    const clubId = clubOf.get(row.activityId);
    if (clubId !== undefined) perClub.set(clubId, (perClub.get(clubId) ?? 0) + row._count._all);
  }
  return perClub;
}

export async function countInterestsPerActivity(range: DateRange, clubId: number) {
  const rows = await prisma.interest.groupBy({
    by: ['activityId'],
    where: interestWhere(range, clubId),
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.activityId, count: row._count._all })));
}

export async function countInterestsPerStatus(
  range: DateRange,
  clubId: number,
): Promise<Map<InterestStatus, number>> {
  const rows = await prisma.interest.groupBy({
    by: ['status'],
    where: interestWhere(range, clubId),
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.status, count: row._count._all })));
}

// ---------------------------------------------------------------------------
// The offer today
// ---------------------------------------------------------------------------

/**
 * Activities parents can find today, optionally for one sport and an age range (an activity counts
 * when its ages overlap the range).
 */
export function countLiveActivities(
  filter: { sportId?: number; minAge?: number; maxAge?: number | null } = {},
) {
  const content: Prisma.ActivityVersionWhereInput = { sportId: filter.sportId };
  if (filter.minAge !== undefined) content.maxAge = { gte: filter.minAge };
  if (filter.maxAge !== undefined && filter.maxAge !== null)
    content.minAge = { lte: filter.maxAge };
  return prisma.activity.count({
    where: { ...visibleToParentsWhere, approvedVersion: { is: content } },
  });
}

export async function countLiveActivitiesPerSport() {
  const rows = await prisma.activityVersion.groupBy({
    by: ['sportId'],
    where: { approvedFor: { is: visibleToParentsWhere } },
    _count: { _all: true },
  });
  return toCounts(rows.map((row) => ({ key: row.sportId, count: row._count._all })));
}

export function countClubs(filter: { blocked?: boolean; withLiveActivity?: boolean } = {}) {
  return prisma.sportsClub.count({
    where: {
      blockedAt: filter.blocked ? { not: null } : undefined,
      activities: filter.withLiveActivity ? { some: visibleToParentsWhere } : undefined,
    },
  });
}

/**
 * Versions with this status. A PENDING or NEEDS_CHANGES version is always the newest version of
 * its activity (activities.md), so this is also the number of activities.
 */
export function countVersionsWithStatus(approvalStatus: 'PENDING' | 'NEEDS_CHANGES') {
  return prisma.activityVersion.count({ where: { approvalStatus } });
}

/** The versions that wait for a review, oldest first: the admin's queue. */
export function findOldestPendingVersions(take: number) {
  return prisma.activityVersion.findMany({
    where: { approvalStatus: 'PENDING' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take,
    select: {
      name: true,
      createdAt: true,
      activity: { select: { id: true, club: { select: { id: true, name: true } } } },
    },
  });
}

// ---------------------------------------------------------------------------
// Names for the rows
// ---------------------------------------------------------------------------

export function findClubSummaries() {
  return prisma.sportsClub.findMany({
    select: { id: true, name: true, blockedAt: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
}

export function findClubSummary(id: number) {
  return prisma.sportsClub.findUnique({
    where: { id },
    select: { id: true, name: true, blockedAt: true },
  });
}

/** The club's activities with the name of their newest version, and which ones are live. */
export async function findClubActivities(clubId: number) {
  const [activities, live] = await prisma.$transaction([
    prisma.activity.findMany({
      where: { clubId },
      select: {
        id: true,
        versions: { orderBy: { id: 'desc' }, take: 1, select: { name: true } },
      },
      orderBy: { id: 'asc' },
    }),
    prisma.activity.findMany({
      where: { clubId, ...visibleToParentsWhere },
      select: { id: true },
    }),
  ]);
  const liveIds = new Set(live.map((activity) => activity.id));
  return activities.map((activity) => ({
    id: activity.id,
    name: activity.versions[0]?.name ?? '',
    live: liveIds.has(activity.id),
  }));
}
