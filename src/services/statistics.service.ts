import { AppError } from '../errors/AppError';
import { ContactChannel, InterestStatus } from '../generated/prisma/enums';
import type { StatisticEventType } from '../generated/prisma/enums';
import * as fundsRepository from '../repositories/funds.repository';
import * as sportsRepository from '../repositories/sports.repository';
import * as statisticsRepository from '../repositories/statistics.repository';
import type { EventFilter } from '../repositories/statistics.repository';
import type {
  AgeGroupResponse,
  ClubReportResponse,
  ClubStatisticsResponse,
  ClubsStatisticsResponse,
  ClubSummaryResponse,
  Collection,
  CountResponse,
  DateRange,
  DemandReportResponse,
  DemandStatisticsResponse,
  FundingStatisticsResponse,
  ListingTotals,
  OfferStatisticsResponse,
  OverviewStatisticsResponse,
  ReportCountResponse,
  SearchesWithoutResultsRow,
  StatisticsMeta,
  WeekCountResponse,
} from '../types/statistics.types';
import type { StatisticsQuery } from '../validators/statistics.validator';
import type { StatisticsPeriod } from './statisticsPeriods.service';
import { chartWeeks, resolvePeriod, toLocalDateString } from './statisticsPeriods.service';

// The administrators' statistics dashboard (docs/statistics.md). Every number is worked out from
// the database on request, so it is never out of date; `generatedAt` says when.
// The rules from the business plan that matter most here:
// - A count of events is null when nothing was recorded in that period, never 0.
// - A comparison (`previous`) is only given when the earlier period was recorded completely.
// - The reports that leave the team hide numbers from 1 to 4 (REPORT_MINIMUM).

/**
 * The age groups for "ages searched" (D2). PLACEHOLDER: the business plan leaves the upper age of
 * the audience to agree (16 or 17), so the last group is "13 and older" until then.
 */
export const AGE_GROUPS: readonly AgeGroupResponse[] = [
  { minAge: 0, maxAge: 3 },
  { minAge: 4, maxAge: 6 },
  { minAge: 7, maxAge: 9 },
  { minAge: 10, maxAge: 12 },
  { minAge: 13, maxAge: null },
];

/** Numbers below this are hidden in reports for people outside the team. */
export const REPORT_MINIMUM = 5;

/** The longest lists on the dashboard (searches without results, the review queue). */
const TOP_ROWS = 10;

interface Context {
  period: StatisticsPeriod;
  collectedSince: Date | null;
  meta: StatisticsMeta;
}

async function loadContext({ month }: StatisticsQuery): Promise<Context> {
  const now = new Date();
  const period = resolvePeriod(month, now);
  const collectedSince = await statisticsRepository.findFirstEventAt();
  const meta: StatisticsMeta = {
    period: {
      month: period.month,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
      complete: period.complete,
      previous: { from: period.previous.from.toISOString(), to: period.previous.to.toISOString() },
    },
    collectedSince: collectedSince?.toISOString() ?? null,
    collection: collectionOf(period, collectedSince),
    generatedAt: now.toISOString(),
  };
  return { period, collectedSince, meta };
}

/** How much of the range the events cover, given when recording started. */
function collectionOf({ from, to }: DateRange, collectedSince: Date | null): Collection {
  if (!collectedSince || collectedSince >= to) return 'NONE';
  return collectedSince <= from ? 'FULL' : 'PARTIAL';
}

function isCollected(context: Context, range: DateRange = context.period) {
  return collectionOf(range, context.collectedSince) !== 'NONE';
}

/** A count of events, for the period and (when it was recorded completely) the earlier period. */
async function eventCount(
  context: Context,
  type: StatisticEventType,
  filter?: EventFilter,
): Promise<CountResponse> {
  const { period, collectedSince } = context;
  const [value, previous] = await Promise.all([
    isCollected(context) ? statisticsRepository.countEvents(type, period, filter) : null,
    collectionOf(period.previous, collectedSince) === 'FULL'
      ? statisticsRepository.countEvents(type, period.previous, filter)
      : null,
  ]);
  return { value, previous };
}

/** A count of records with their own date (accounts, interests): always known. */
async function recordCount(
  { period }: Context,
  count: (range: DateRange) => Promise<number>,
): Promise<CountResponse> {
  const [value, previous] = await Promise.all([count(period), count(period.previous)]);
  return { value, previous };
}

/** A weekly chart of one event type (the last weeks up to the end of the period). */
function weeklyCount(
  context: Context,
  type: StatisticEventType,
  filter?: EventFilter,
): Promise<WeekCountResponse[]> {
  return Promise.all(
    chartWeeks(context.period).map(async (week) => {
      const collection = collectionOf(week, context.collectedSince);
      return {
        weekStart: toLocalDateString(week.from),
        value:
          collection === 'NONE' ? null : await statisticsRepository.countEvents(type, week, filter),
        partial: week.cut || collection === 'PARTIAL',
      };
    }),
  );
}

/** A count from a groupBy map; null when nothing was recorded in the period. */
function countIn<K>(counts: Map<K, number> | null, key: K): number | null {
  return counts ? (counts.get(key) ?? 0) : null;
}

function toClubSummary(club: {
  id: number;
  name: string;
  blockedAt: Date | null;
}): ClubSummaryResponse {
  return { id: club.id, name: club.name, blocked: club.blockedAt !== null };
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export async function getOverview(query: StatisticsQuery): Promise<OverviewStatisticsResponse> {
  const context = await loadContext(query);
  const { period } = context;
  const [
    visits,
    weeklyVisits,
    newParentAccounts,
    total,
    blockedNow,
    contactClicks,
    interests,
    fundLinkClicks,
    liveActivities,
    clubsWithLiveActivity,
    searchesWithoutResults,
    activitiesWaitingForReview,
  ] = await Promise.all([
    eventCount(context, 'VISIT'),
    weeklyCount(context, 'VISIT'),
    recordCount(context, statisticsRepository.countParentsCreated),
    statisticsRepository.countParentsCreatedBefore(period.to),
    statisticsRepository.countBlockedParentsCreatedBefore(period.to),
    eventCount(context, 'CONTACT_CLICK'),
    recordCount(context, (range) => statisticsRepository.countInterests(range)),
    eventCount(context, 'FUND_LINK_CLICK'),
    statisticsRepository.countLiveActivities(),
    statisticsRepository.countClubs({ withLiveActivity: true }),
    eventCount(context, 'SEARCH', { maxResults: 0 }),
    statisticsRepository.countVersionsWithStatus('PENDING'),
  ]);
  return {
    ...context.meta,
    visits,
    weeklyVisits,
    newParentAccounts,
    parentAccounts: { total, blockedNow },
    contactClicks,
    interests,
    fundLinkClicks,
    offerToday: { liveActivities, clubsWithLiveActivity },
    attention: {
      searchesWithoutResults: searchesWithoutResults.value,
      activitiesWaitingForReview,
    },
  };
}

// ---------------------------------------------------------------------------
// Families and demand
// ---------------------------------------------------------------------------

function ageGroupIndex(age: number): number {
  return AGE_GROUPS.findIndex(
    (group) => age >= group.minAge && (group.maxAge === null || age <= group.maxAge),
  );
}

export async function getDemand(query: StatisticsQuery): Promise<DemandStatisticsResponse> {
  const context = await loadContext(query);
  const { period } = context;
  const collected = isCollected(context);
  const [
    searches,
    searchesWithoutResults,
    searchesWithFewResults,
    perSport,
    perAge,
    withoutResults,
    sports,
  ] = await Promise.all([
    eventCount(context, 'SEARCH'),
    eventCount(context, 'SEARCH', { maxResults: 0 }),
    eventCount(context, 'SEARCH', { minResults: 1, maxResults: 2 }),
    collected ? statisticsRepository.countSearchesPerSport(period) : new Map<number, number>(),
    collected ? statisticsRepository.countSearchesPerAge(period) : new Map<number, number>(),
    collected ? statisticsRepository.countSearchesWithoutResults(period) : [],
    sportsRepository.findAllSports(),
  ]);

  const sportRows = sports
    .map((sport) => ({
      sport: { id: sport.id, name: sport.name },
      searches: perSport.get(sport.id) ?? 0,
    }))
    .filter((row) => row.searches > 0)
    .sort((a, b) => b.searches - a.searches || a.sport.name.localeCompare(b.sport.name));

  const perGroup = AGE_GROUPS.map(() => 0);
  for (const [age, count] of perAge) {
    const index = ageGroupIndex(age);
    if (index >= 0) perGroup[index] += count;
  }

  return {
    ...context.meta,
    searches,
    searchesWithoutResults,
    searchesWithFewResults,
    sports: sportRows,
    ageGroups: collected
      ? AGE_GROUPS.map((ageGroup, index) => ({ ageGroup, searches: perGroup[index] ?? 0 }))
      : [],
    topSearchesWithoutResults: await topSearchesWithoutResults(withoutResults, sports),
  };
}

/** D5: the searches without results grouped by sport and age group, most frequent first. */
async function topSearchesWithoutResults(
  rows: { sportId: number | null; age: number | null; searches: number }[],
  sports: { id: number; name: string }[],
): Promise<SearchesWithoutResultsRow[]> {
  const groups = new Map<
    string,
    { sportId: number | null; group: number | null; searches: number }
  >();
  for (const row of rows) {
    const group = row.age === null ? null : ageGroupIndex(row.age);
    const key = `${row.sportId ?? '-'}|${group ?? '-'}`;
    const existing = groups.get(key) ?? { sportId: row.sportId, group, searches: 0 };
    existing.searches += row.searches;
    groups.set(key, existing);
  }
  const top = [...groups.values()].sort((a, b) => b.searches - a.searches).slice(0, TOP_ROWS);
  const sportById = new Map(sports.map((sport) => [sport.id, sport]));

  return Promise.all(
    top.map(async ({ sportId, group, searches }) => {
      const sport = sportId === null ? undefined : sportById.get(sportId);
      const ageGroup = group === null ? null : (AGE_GROUPS[group] ?? null);
      return {
        sport: sport ? { id: sport.id, name: sport.name } : null,
        ageGroup,
        searches,
        liveActivitiesToday: await statisticsRepository.countLiveActivities({
          sportId: sport?.id,
          minAge: ageGroup?.minAge,
          maxAge: ageGroup?.maxAge,
        }),
      };
    }),
  );
}

// ---------------------------------------------------------------------------
// Clubs
// ---------------------------------------------------------------------------

/** K1, K2, C1, C2 and the interests, for all clubs or for one. */
async function listingTotals(context: Context, clubId?: number): Promise<ListingTotals> {
  const [impressions, detailViews, detailViewsFromResults, contactClicks, interests] =
    await Promise.all([
      eventCount(context, 'LISTING_IMPRESSION', { clubId }),
      eventCount(context, 'DETAIL_VIEW', { clubId }),
      eventCount(context, 'DETAIL_VIEW', { clubId, fromResults: true }),
      eventCount(context, 'CONTACT_CLICK', { clubId }),
      recordCount(context, (range) => statisticsRepository.countInterests(range, clubId)),
    ]);
  return {
    impressions,
    detailViews,
    detailViewsFromResults,
    resultsToDetailsRate: rate(detailViewsFromResults.value, impressions.value),
    contactClicks,
    interests,
  };
}

/** A share from 0 to 1, rounded to 4 decimals; null when there is nothing to divide by. */
function rate(part: number | null, whole: number | null): number | null {
  if (part === null || !whole) return null;
  return Math.round((part / whole) * 10_000) / 10_000;
}

export async function getClubs(query: StatisticsQuery): Promise<ClubsStatisticsResponse> {
  const context = await loadContext(query);
  const { period } = context;
  const collected = isCollected(context);
  const [clubs, totals, impressions, detailViews, contactClicks, interests] = await Promise.all([
    statisticsRepository.findClubSummaries(),
    listingTotals(context),
    collected ? statisticsRepository.countEventsPerClub('LISTING_IMPRESSION', period) : null,
    collected ? statisticsRepository.countEventsPerClub('DETAIL_VIEW', period) : null,
    collected ? statisticsRepository.countEventsPerClub('CONTACT_CLICK', period) : null,
    statisticsRepository.countInterestsPerClub(period),
  ]);
  const data = clubs
    .map((club) => ({
      club: toClubSummary(club),
      impressions: countIn(impressions, club.id),
      detailViews: countIn(detailViews, club.id),
      contactClicks: countIn(contactClicks, club.id),
      interests: interests.get(club.id) ?? 0,
    }))
    // Most shown first; the list from the database is sorted by name already.
    .sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0));
  return { ...context.meta, totals, data };
}

async function findClubOrThrow(id: number) {
  const club = await statisticsRepository.findClubSummary(id);
  if (!club) throw new AppError(404, 'Club not found');
  return club;
}

const CHANNELS = Object.values(ContactChannel);

export async function getClub(id: number, query: StatisticsQuery): Promise<ClubStatisticsResponse> {
  const club = await findClubOrThrow(id);
  const context = await loadContext(query);
  const { period } = context;
  const collected = isCollected(context);
  const [
    totals,
    perChannel,
    perStatus,
    weeklyDetailViews,
    activities,
    impressions,
    detailViews,
    contactClicks,
    interests,
  ] = await Promise.all([
    listingTotals(context, id),
    collected ? statisticsRepository.countContactClicksPerChannel(period, id) : null,
    statisticsRepository.countInterestsPerStatus(period, id),
    weeklyCount(context, 'DETAIL_VIEW', { clubId: id }),
    statisticsRepository.findClubActivities(id),
    collected
      ? statisticsRepository.countEventsPerActivity('LISTING_IMPRESSION', period, id)
      : null,
    collected ? statisticsRepository.countEventsPerActivity('DETAIL_VIEW', period, id) : null,
    collected ? statisticsRepository.countEventsPerActivity('CONTACT_CLICK', period, id) : null,
    statisticsRepository.countInterestsPerActivity(period, id),
  ]);
  return {
    ...context.meta,
    club: toClubSummary(club),
    ...totals,
    contactClicksByChannel: CHANNELS.map((channel) => ({
      channel,
      clicks: countIn(perChannel, channel),
    })),
    interestsByStatus: Object.values(InterestStatus).map((status) => ({
      status,
      interests: perStatus.get(status) ?? 0,
    })),
    weeklyDetailViews,
    activities: activities.map((activity) => ({
      activity,
      impressions: countIn(impressions, activity.id),
      detailViews: countIn(detailViews, activity.id),
      contactClicks: countIn(contactClicks, activity.id),
      interests: interests.get(activity.id) ?? 0,
    })),
  };
}

// ---------------------------------------------------------------------------
// Funding information
// ---------------------------------------------------------------------------

export async function getFunding(query: StatisticsQuery): Promise<FundingStatisticsResponse> {
  const context = await loadContext(query);
  const [infoViews, fundLinkClicks, weeklyFundLinkClicks, perFund, funds, completions] =
    await Promise.all([
      eventCount(context, 'FUNDING_INFO_VIEW'),
      eventCount(context, 'FUND_LINK_CLICK'),
      weeklyCount(context, 'FUND_LINK_CLICK'),
      isCollected(context) ? statisticsRepository.countFundLinkClicksPerFund(context.period) : null,
      fundsRepository.findAllFunds(),
      eventCount(context, 'QUESTIONNAIRE_COMPLETED'),
    ]);
  return {
    ...context.meta,
    infoViews,
    fundLinkClicks,
    weeklyFundLinkClicks,
    funds: funds.map((fund) => ({
      fund: { id: fund.id, name: fund.name },
      clicks: countIn(perFund, fund.id),
    })),
    questionnaireCompletions: completions,
  };
}

// ---------------------------------------------------------------------------
// The offer and the admin's work, today
// ---------------------------------------------------------------------------

export async function getOffer(): Promise<OfferStatisticsResponse> {
  const generatedAt = new Date().toISOString();
  const [
    total,
    blocked,
    withLiveActivity,
    live,
    waitingForReview,
    needsChanges,
    perSport,
    sports,
    queue,
  ] = await Promise.all([
    statisticsRepository.countClubs(),
    statisticsRepository.countClubs({ blocked: true }),
    statisticsRepository.countClubs({ withLiveActivity: true }),
    statisticsRepository.countLiveActivities(),
    statisticsRepository.countVersionsWithStatus('PENDING'),
    statisticsRepository.countVersionsWithStatus('NEEDS_CHANGES'),
    statisticsRepository.countLiveActivitiesPerSport(),
    sportsRepository.findAllSports(),
    statisticsRepository.findOldestPendingVersions(TOP_ROWS),
  ]);
  return {
    generatedAt,
    clubs: { total, blocked, withLiveActivity },
    activities: { live, waitingForReview, needsChanges },
    liveActivitiesBySport: sports
      .map((sport) => ({
        sport: { id: sport.id, name: sport.name },
        activities: perSport.get(sport.id) ?? 0,
      }))
      .sort((a, b) => b.activities - a.activities || a.sport.name.localeCompare(b.sport.name)),
    reviewQueue: queue.map((version) => ({
      activity: { id: version.activity.id, name: version.name },
      club: version.activity.club,
      submittedAt: version.createdAt.toISOString(),
    })),
  };
}

// ---------------------------------------------------------------------------
// Reports for people outside the team
// ---------------------------------------------------------------------------

/** 1 to 4 is hidden; 0 is shown (it describes nobody); null stays "not measured". */
export function hideSmall(value: number | null): ReportCountResponse {
  if (value !== null && value > 0 && value < REPORT_MINIMUM) return { value: null, hidden: true };
  return { value, hidden: false };
}

/**
 * The parts of a total that is shown. When exactly one part is hidden, the total minus the other
 * parts would give it away, so the smallest other part is hidden as well.
 */
export function hideSmallParts(parts: (number | null)[]): ReportCountResponse[] {
  const result = parts.map(hideSmall);
  if (result.filter((part) => part.hidden).length !== 1) return result;
  const shown = result
    .map((part, index) => ({ value: part.value, index }))
    .filter((part): part is { value: number; index: number } => part.value !== null);
  const smallest = shown.sort((a, b) => a.value - b.value)[0];
  if (smallest) result[smallest.index] = { value: null, hidden: true };
  return result;
}

/** What the club receives (prepared by an administrator): only the club's own numbers. */
export async function getClubReport(
  id: number,
  query: StatisticsQuery,
): Promise<ClubReportResponse> {
  const statistics = await getClub(id, query);
  const contactClicks = hideSmall(statistics.contactClicks.value);
  const channelValues = statistics.contactClicksByChannel.map((row) => row.clicks);
  // Hiding the parts only matters while the total is shown.
  const channels = contactClicks.hidden
    ? channelValues.map(hideSmall)
    : hideSmallParts(channelValues);
  return {
    period: statistics.period,
    collectedSince: statistics.collectedSince,
    collection: statistics.collection,
    generatedAt: statistics.generatedAt,
    club: { id: statistics.club.id, name: statistics.club.name },
    impressions: hideSmall(statistics.impressions.value),
    detailViews: hideSmall(statistics.detailViews.value),
    contactClicks,
    contactClicksByChannel: statistics.contactClicksByChannel.map((row, index) => ({
      channel: row.channel,
      clicks: channels[index] ?? hideSmall(row.clicks),
    })),
    interests: hideSmall(statistics.interests.value),
    weeklyDetailViews: statistics.weeklyDetailViews.map((week) => ({
      ...week,
      value: hideSmall(week.value),
    })),
  };
}

/** For talks with clubs and the municipality: what families look for, without small numbers. */
export async function getDemandReport(query: StatisticsQuery): Promise<DemandReportResponse> {
  const demand = await getDemand(query);
  return {
    period: demand.period,
    collectedSince: demand.collectedSince,
    collection: demand.collection,
    generatedAt: demand.generatedAt,
    searches: demand.searches.value,
    searchesWithoutResults: demand.searchesWithoutResults.value,
    searchesWithFewResults: demand.searchesWithFewResults.value,
    sports: demand.sports.map((row) => ({ sport: row.sport, searches: hideSmall(row.searches) })),
    ageGroups: demand.ageGroups.map((row) => ({
      ageGroup: row.ageGroup,
      searches: hideSmall(row.searches),
    })),
    topSearchesWithoutResults: demand.topSearchesWithoutResults.filter(
      (row) => row.searches >= REPORT_MINIMUM,
    ),
  };
}
