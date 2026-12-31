import { describe, expect, it, vi } from 'vitest';

import { hideSmall, hideSmallParts } from '../src/services/statistics.service';
import {
  WEEKS_IN_CHART,
  chartWeeks,
  resolvePeriod,
  startOfLocalDay,
  toLocalDateString,
} from '../src/services/statisticsPeriods.service';

// Unit tests for the rules of the statistics that need no database:
// - months and weeks start at midnight in Amsterdam, also around daylight saving time
// - a running month ends now and is compared with the same stretch of the month before
// - a month that hasn't started is refused
// - reports hide numbers from 1 to 4, and a second number when one hidden number could be
//   worked out from the total
vi.mock('../src/repositories/statistics.repository');

describe('startOfLocalDay', () => {
  it('is 23:00 UTC the day before in winter and 22:00 UTC in summer', () => {
    expect(startOfLocalDay(2026, 1, 15).toISOString()).toBe('2026-01-14T23:00:00.000Z');
    expect(startOfLocalDay(2026, 7, 15).toISOString()).toBe('2026-07-14T22:00:00.000Z');
  });

  it('is right on the days the clocks change (29 March and 25 October 2026)', () => {
    expect(startOfLocalDay(2026, 3, 29).toISOString()).toBe('2026-03-28T23:00:00.000Z');
    expect(startOfLocalDay(2026, 3, 30).toISOString()).toBe('2026-03-29T22:00:00.000Z');
    expect(startOfLocalDay(2026, 10, 25).toISOString()).toBe('2026-10-24T22:00:00.000Z');
    expect(startOfLocalDay(2026, 10, 26).toISOString()).toBe('2026-10-25T23:00:00.000Z');
  });

  it('carries a month or day that runs over into the next or previous month', () => {
    expect(startOfLocalDay(2026, 13, 1).toISOString()).toBe('2026-12-31T23:00:00.000Z');
    expect(startOfLocalDay(2026, 12, 0).toISOString()).toBe('2026-11-29T23:00:00.000Z');
  });
});

describe('resolvePeriod', () => {
  const now = new Date('2026-12-15T12:00:00.000Z');

  it('takes a month that is over completely and compares it with the whole month before', () => {
    const period = resolvePeriod('2026-11', now);

    expect(period).toEqual({
      month: '2026-11',
      from: new Date('2026-10-31T23:00:00.000Z'),
      to: new Date('2026-11-30T23:00:00.000Z'),
      complete: true,
      previous: {
        // October starts in summer time and ends in winter time.
        from: new Date('2026-09-30T22:00:00.000Z'),
        to: new Date('2026-10-31T23:00:00.000Z'),
      },
    });
  });

  it('ends a running month now and compares it with as many days of the month before', () => {
    const period = resolvePeriod(undefined, now);

    expect(period.month).toBe('2026-12');
    expect(period.complete).toBe(false);
    expect(period.from.toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(period.to).toEqual(now);
    // 14 days and 13 hours after the start of November.
    expect(period.previous.from.toISOString()).toBe('2026-10-31T23:00:00.000Z');
    expect(period.previous.to.toISOString()).toBe('2026-11-15T12:00:00.000Z');
  });

  it('never lets the earlier stretch run into the month itself', () => {
    // 31 March is longer than all of February.
    const period = resolvePeriod(undefined, new Date('2027-03-31T12:00:00.000Z'));

    expect(period.previous.to).toEqual(period.from);
  });

  it('refuses a month that has not started yet', () => {
    expect(() => resolvePeriod('2027-01', now)).toThrow('This month has not started yet');
  });
});

describe('chartWeeks', () => {
  it('gives the weeks up to the end of the period, Monday to Monday, the last one cut off', () => {
    const weeks = chartWeeks(resolvePeriod('2026-11', new Date('2026-12-15T12:00:00.000Z')));

    expect(weeks).toHaveLength(WEEKS_IN_CHART);
    expect(weeks.map((week) => toLocalDateString(week.from))).toEqual([
      '2026-09-14',
      '2026-09-21',
      '2026-09-28',
      '2026-10-05',
      '2026-10-12',
      '2026-10-19',
      '2026-10-26',
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
      '2026-11-23',
      '2026-11-30',
    ]);
    // 30 November is a Monday, so the last week of November is one day long.
    const last = weeks.at(-1)!;
    expect(last.to.toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(last.cut).toBe(true);
    expect(weeks.slice(0, -1).every((week) => !week.cut)).toBe(true);
    // Each week starts where the one before ended, also across the change to winter time.
    weeks.slice(1).forEach((week, index) => expect(week.from).toEqual(weeks[index]!.to));
  });
});

describe('hideSmall', () => {
  it('hides 1 to 4, shows 0 and 5 and up, and keeps "not measured"', () => {
    expect([0, 1, 4, 5, 120, null].map(hideSmall)).toEqual([
      { value: 0, hidden: false },
      { value: null, hidden: true },
      { value: null, hidden: true },
      { value: 5, hidden: false },
      { value: 120, hidden: false },
      { value: null, hidden: false },
    ]);
  });
});

describe('hideSmallParts', () => {
  it('also hides the smallest other part when only one part is hidden', () => {
    // 8 clicks: 2 by email could be worked out as 8 - 6 if only the 2 was hidden.
    expect(hideSmallParts([6, 2])).toEqual([
      { value: null, hidden: true },
      { value: null, hidden: true },
    ]);
    expect(hideSmallParts([9, 3, 7])).toEqual([
      { value: 9, hidden: false },
      { value: null, hidden: true },
      { value: null, hidden: true },
    ]);
  });

  it('hides nothing more when no part or several parts are hidden', () => {
    expect(hideSmallParts([6, 0])).toEqual([
      { value: 6, hidden: false },
      { value: 0, hidden: false },
    ]);
    expect(hideSmallParts([2, 3, 9])).toEqual([
      { value: null, hidden: true },
      { value: null, hidden: true },
      { value: 9, hidden: false },
    ]);
  });
});
