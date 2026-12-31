import type { InterestStatus } from '../generated/prisma/enums';
import type { SportResponse } from './activities.types';

// The statistics for administrators (docs/statistics.md). The metric ids in the comments (R1, D5,
// ...) are the ids of the business plan's metric catalogue, so a number on the dashboard can be
// traced back to its definition.

export interface DateRange {
  from: Date;
  /** Exclusive: the first moment that is no longer in the range. */
  to: Date;
}

/** Response of POST /api/statistics/events: how many events were stored (0 when ignored). */
export interface RecordedEventsResponse {
  recorded: number;
}

// ---------------------------------------------------------------------------
// Shared parts of the dashboard responses
// ---------------------------------------------------------------------------

export interface DateRangeResponse {
  from: string;
  to: string;
}

export interface PeriodResponse extends DateRangeResponse {
  /** "2026-11" */
  month: string;
  /** False while the month is still running: `to` is then the moment of the request. */
  complete: boolean;
  /**
   * What the `previous` values cover: the month before, or (while this month runs) the same number
   * of days at its start.
   */
  previous: DateRangeResponse;
}

/**
 * How much of the period the recorded events cover. NONE: nothing was recorded yet (the counts are
 * null, never 0). PARTIAL: recording started during the period (see `collectedSince`).
 */
export type Collection = 'FULL' | 'PARTIAL' | 'NONE';

export interface StatisticsMeta {
  period: PeriodResponse;
  /** When the first event was recorded; null when nothing has been recorded yet. */
  collectedSince: string | null;
  collection: Collection;
  /** When these numbers were worked out ("last refresh time"). */
  generatedAt: string;
}

/**
 * A count for the period and for the earlier period. `value` is null when it wasn't measured then
 * (never 0, so "nothing measured" and "nothing happened" look different). `previous` is null when
 * the earlier period wasn't measured completely, so a comparison would be misleading.
 */
export interface CountResponse {
  value: number | null;
  previous: number | null;
}

export interface WeekCountResponse {
  /** The Monday the week starts, as a date in Amsterdam: "2026-11-23". */
  weekStart: string;
  /** null: nothing was recorded yet in this week. */
  value: number | null;
  /** True when the week isn't complete: cut off by the end of the period, or recording started. */
  partial: boolean;
}

export interface ClubSummaryResponse {
  id: number;
  name: string;
  blocked: boolean;
}

/** An age group of the "ages searched" (D2). `maxAge` null: and older. */
export interface AgeGroupResponse {
  minAge: number;
  maxAge: number | null;
}

// ---------------------------------------------------------------------------
// GET /api/admin/statistics/overview
// ---------------------------------------------------------------------------

export interface OverviewStatisticsResponse extends StatisticsMeta {
  /** R1: browsing sessions, not people. */
  visits: CountResponse;
  weeklyVisits: WeekCountResponse[];
  /** R3: parent accounts created in the period. */
  newParentAccounts: CountResponse;
  /** R3: accounts that existed at the end of the period (deleted ones are gone), blocked now. */
  parentAccounts: { total: number; blockedNow: number };
  /**
   * C2: "Toon interesse" sent to a club in the period. The only way a parent reaches a club in the
   * app (parents don't see a club's phone or email), and a record, so known from before recording.
   */
  interests: CountResponse;
  /** F4: clicks on a fund's application link. */
  fundLinkClicks: CountResponse;
  /** S1/S2, today (past totals would need snapshots). */
  offerToday: { liveActivities: number; clubsWithLiveActivity: number };
  attention: {
    /** D5: searches without a single result in the period. */
    searchesWithoutResults: number | null;
    /** Activities (new or changed) that wait for an administrator, today. */
    activitiesWaitingForReview: number;
  };
}

// ---------------------------------------------------------------------------
// GET /api/admin/statistics/demand
// ---------------------------------------------------------------------------

export interface SearchesWithoutResultsRow {
  /** null: no sport was chosen. */
  sport: SportResponse | null;
  /** null: no age was chosen. */
  ageGroup: AgeGroupResponse | null;
  searches: number;
  /** Activities parents can find today for this sport and age group. */
  liveActivitiesToday: number;
}

export interface DemandStatisticsResponse extends StatisticsMeta {
  /** Searches with a sport or an age (or a child) in the filter. */
  searches: CountResponse;
  /** D5: searches that found nothing, and searches that found only 1 or 2 activities. */
  searchesWithoutResults: CountResponse;
  searchesWithFewResults: CountResponse;
  /** D1: per sport chosen in the filter, most searched first. */
  sports: { sport: SportResponse; searches: number }[];
  /** D2: per age group, youngest first; every group, also with 0. */
  ageGroups: { ageGroup: AgeGroupResponse; searches: number }[];
  /** D5: the most frequent searches that found nothing (at most 10). */
  topSearchesWithoutResults: SearchesWithoutResultsRow[];
}

// ---------------------------------------------------------------------------
// GET /api/admin/statistics/clubs and /clubs/:id
// ---------------------------------------------------------------------------

/** K1, K2 and C2 (interests), for a club or an activity. */
export interface ListingCounts {
  impressions: number | null;
  detailViews: number | null;
  interests: number;
}

export interface ListingTotals {
  /** K1: times an activity was shown in a loaded results page. */
  impressions: CountResponse;
  /** K2: detail pages opened, also directly (a link, a bookmark). */
  detailViews: CountResponse;
  /** The detail pages opened from the results list (the numerator of C1). */
  detailViewsFromResults: CountResponse;
  /** C1: detailViewsFromResults / impressions, 0 to 1; null without impressions. */
  resultsToDetailsRate: number | null;
  /** C2: "Toon interesse" sent to the club. */
  interests: CountResponse;
  /** interests / detailViews, 0 to 1: the last step from shown to interest; null without views. */
  detailsToInterestRate: number | null;
}

export interface ClubsStatisticsResponse extends StatisticsMeta {
  totals: ListingTotals;
  /** Every club, most shown first. */
  data: (ListingCounts & { club: ClubSummaryResponse })[];
}

export interface ClubStatisticsResponse extends StatisticsMeta, ListingTotals {
  club: ClubSummaryResponse;
  /** The interests of the period by the status the club gave them (today's status). */
  interestsByStatus: { status: InterestStatus; interests: number }[];
  weeklyDetailViews: WeekCountResponse[];
  /** The club's current activities; `live` = parents can find it today. */
  activities: (ListingCounts & { activity: { id: number; name: string; live: boolean } })[];
}

// ---------------------------------------------------------------------------
// GET /api/admin/statistics/funding
// ---------------------------------------------------------------------------

export interface FundingStatisticsResponse extends StatisticsMeta {
  /** F1: the page about financial help opened. */
  infoViews: CountResponse;
  /** F4: application links clicked, all funds together. */
  fundLinkClicks: CountResponse;
  weeklyFundLinkClicks: WeekCountResponse[];
  /** F4 per fund (the funds that exist today). */
  funds: { fund: { id: number; name: string }; clicks: number | null }[];
  /** F3: the Jeugdfonds questionnaire finished. Not an application, not a decision. */
  questionnaireCompletions: CountResponse;
}

// ---------------------------------------------------------------------------
// GET /api/admin/statistics/offer (today, no period)
// ---------------------------------------------------------------------------

export interface OfferStatisticsResponse {
  generatedAt: string;
  /** S1 */
  clubs: { total: number; blocked: number; withLiveActivity: number };
  /** S2: live = parents can find it. */
  activities: { live: number; waitingForReview: number; needsChanges: number };
  /** S2 per sport (the approved version's sport); every sport, also with 0. */
  liveActivitiesBySport: { sport: SportResponse; activities: number }[];
  /** S3: what waits for a review, oldest first (at most 10). */
  reviewQueue: {
    activity: { id: number; name: string };
    club: { id: number; name: string };
    submittedAt: string;
  }[];
}

// ---------------------------------------------------------------------------
// Reports for people outside the team: small numbers are hidden
// ---------------------------------------------------------------------------

/**
 * A number in a report that leaves the team (a club, the municipality). `hidden`: it was between 1
 * and 4 and is left out, so it can't describe one or a few families (business plan, "Reporting and
 * retention safeguards"). `value` null and `hidden` false: not measured.
 */
export interface ReportCountResponse {
  value: number | null;
  hidden: boolean;
}

/** GET /api/admin/statistics/reports/club/:id */
export interface ClubReportResponse extends StatisticsMeta {
  club: { id: number; name: string };
  impressions: ReportCountResponse;
  detailViews: ReportCountResponse;
  interests: ReportCountResponse;
  weeklyDetailViews: (Omit<WeekCountResponse, 'value'> & { value: ReportCountResponse })[];
  /** The club's current activities. A part that the shown total would give away is hidden too. */
  activities: {
    activity: { id: number; name: string; live: boolean };
    impressions: ReportCountResponse;
    detailViews: ReportCountResponse;
    interests: ReportCountResponse;
  }[];
}

/** GET /api/admin/statistics/reports/demand */
export interface DemandReportResponse extends StatisticsMeta {
  /** Totals of all of Local Heroes: not hidden. */
  searches: number | null;
  searchesWithoutResults: number | null;
  searchesWithFewResults: number | null;
  sports: { sport: SportResponse; searches: ReportCountResponse }[];
  ageGroups: { ageGroup: AgeGroupResponse; searches: ReportCountResponse }[];
  /** Only the rows with at least 5 searches. */
  topSearchesWithoutResults: SearchesWithoutResultsRow[];
}
