import { AppError } from '../errors/AppError';
import type { DateRange } from '../types/statistics.types';

// Months and weeks for the statistics, in Dutch time (business plan: "label dates in
// Europe/Amsterdam"). The database stores UTC, so a month is turned into the two UTC moments where
// it starts and ends here, and the queries count between those. MySQL can't do this itself: the
// Docker image has no time zone tables for CONVERT_TZ.

const TIME_ZONE = 'Europe/Amsterdam';

// How many weeks a weekly chart shows (the mock-ups: "last 12 weeks").
export const WEEKS_IN_CHART = 12;

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  weekday: 'short',
});

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface LocalDate {
  year: number;
  /** 1-12 */
  month: number;
  day: number;
  /** 0 = Monday ... 6 = Sunday */
  weekday: number;
}

/** The date and time in Amsterdam at this moment. */
function localParts(date: Date) {
  const values = Object.fromEntries(parts.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    weekday: WEEKDAYS.indexOf(values.weekday ?? ''),
  };
}

export function localDate(date: Date): LocalDate {
  const { year, month, day, weekday } = localParts(date);
  return { year, month, day, weekday };
}

/** How far Amsterdam is ahead of UTC at this moment, in milliseconds (1 or 2 hours). */
function offsetMs(instant: number): number {
  const local = localParts(new Date(instant));
  const asUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/**
 * The moment the day starts (00:00) in Amsterdam. `month` and `day` may run over (month 13, day 0,
 * day -3): Date.UTC carries them into the next or previous month or year. Midnight is never in a
 * daylight saving jump (those are at 02:00 and 03:00), so it always exists exactly once.
 */
export function startOfLocalDay(year: number, month: number, day: number): Date {
  const midnightAsUtc = Date.UTC(year, month - 1, day);
  // The offset of the guess can differ from the offset at the real moment when a jump lies between
  // them, so look again at the result.
  const guess = midnightAsUtc - offsetMs(midnightAsUtc);
  return new Date(midnightAsUtc - offsetMs(guess));
}

/** "2026-11" for the month this moment is in, in Amsterdam. */
export function monthOf(date: Date): string {
  const { year, month } = localDate(date);
  return `${year}-${String(month).padStart(2, '0')}`;
}

export interface StatisticsPeriod extends DateRange {
  /** "2026-11" */
  month: string;
  /** False while the month is still running: `to` is then now. */
  complete: boolean;
  /** The earlier period that `previous` values cover; as long as this one (see below). */
  previous: DateRange;
}

/**
 * The month to report on (default: the current month). A month that is still running ends now, and
 * is compared with the same stretch of the month before (1 to 15 November with 1 to 15 October),
 * so the comparison is fair ("comparisons use equivalent periods").
 */
export function resolvePeriod(month: string | undefined, now = new Date()): StatisticsPeriod {
  const chosen = month ?? monthOf(now);
  const [year, monthNumber] = chosen.split('-').map(Number) as [number, number];
  const from = startOfLocalDay(year, monthNumber, 1);
  const end = startOfLocalDay(year, monthNumber + 1, 1);
  if (from > now) {
    throw new AppError(400, 'This month has not started yet');
  }
  const complete = end <= now;
  const to = complete ? end : now;

  const previousFrom = startOfLocalDay(year, monthNumber - 1, 1);
  const previousTo = complete
    ? from
    : new Date(Math.min(previousFrom.getTime() + (to.getTime() - from.getTime()), from.getTime()));

  return { month: chosen, from, to, complete, previous: { from: previousFrom, to: previousTo } };
}

export interface ChartWeek extends DateRange {
  /** True for the last week when the period ends before Sunday is over. */
  cut: boolean;
}

/**
 * The weeks (Monday to Monday, Amsterdam) of a weekly chart: WEEKS_IN_CHART weeks, the last one the
 * week in which the period ends. That week stops at the end of the period, so a chart for November
 * never counts December.
 */
export function chartWeeks(period: DateRange): ChartWeek[] {
  const lastMoment = new Date(period.to.getTime() - 1);
  const { year, month, day, weekday } = localDate(lastMoment);
  const weeks: ChartWeek[] = [];
  for (let i = WEEKS_IN_CHART - 1; i >= 0; i -= 1) {
    const monday = day - weekday - 7 * i;
    const from = startOfLocalDay(year, month, monday);
    const nextMonday = startOfLocalDay(year, month, monday + 7);
    const cut = nextMonday > period.to;
    weeks.push({ from, to: cut ? period.to : nextMonday, cut });
  }
  return weeks;
}

/** "2026-11-23": the date in Amsterdam, for the start of a week in a chart. */
export function toLocalDateString(date: Date): string {
  const { year, month, day } = localDate(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
