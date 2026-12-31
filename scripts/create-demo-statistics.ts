// Fills the development database with SIMULATED statistic events for the last 12 weeks, so the
// admin statistics dashboard can be tried without weeks of real browsing. Development only.
// The numbers are made up (the business plan: "example data in a prototype must be marked as
// simulated"); remove them again before you show the dashboard as real.
// Searches use the activities that are live in your database, so "searches without results" fit
// the offer you see. Run `npm run db:seed` first.
// Usage: npm run statistics:demo            adds the events (refused when there are events already)
//        npm run statistics:demo -- --remove deletes ALL statistic events of the database
import { env } from '../src/config/env';
import { prisma } from '../src/db/prisma';
import type { Prisma } from '../src/generated/prisma/client';
import { visibleToParentsWhere } from '../src/repositories/activities.repository';

const DAYS = 12 * 7;

// A small seeded random generator (mulberry32): every run makes the same numbers.
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  if (env.NODE_ENV === 'production') {
    throw new Error('statistics:demo may not be used in production');
  }
  if (process.argv.includes('--remove')) {
    const { count } = await prisma.statisticEvent.deleteMany();
    console.log(`Removed ${count} statistic events.`);
    return;
  }
  if ((await prisma.statisticEvent.count()) > 0) {
    throw new Error(
      'There are statistic events already. Remove them first: npm run statistics:demo -- --remove',
    );
  }

  const [activities, sports, funds] = await Promise.all([
    prisma.activity.findMany({
      where: visibleToParentsWhere,
      select: {
        id: true,
        clubId: true,
        approvedVersion: { select: { sportId: true, minAge: true, maxAge: true } },
      },
    }),
    prisma.sport.findMany({ select: { id: true } }),
    prisma.fund.findMany({ select: { id: true } }),
  ]);
  if (activities.length === 0 || sports.length === 0) {
    throw new Error('No live activities or sports. Run npm run db:seed first.');
  }

  const next = random(2026);
  const pick = <T>(list: T[]): T => list[Math.floor(next() * list.length)]!;
  const events: Prisma.StatisticEventCreateManyInput[] = [];
  const now = Date.now();

  for (let day = DAYS; day >= 0; day -= 1) {
    const dayStart = now - day * 24 * 60 * 60 * 1000;
    // From about 20 visits a day 12 weeks ago to about 45 today, never in the future.
    const visits = Math.round(20 + (25 * (DAYS - day)) / DAYS + next() * 10);
    for (let visit = 0; visit < visits; visit += 1) {
      const at = () => new Date(Math.min(dayStart + next() * 8 * 60 * 60 * 1000, now));
      events.push({ type: 'VISIT', occurredAt: at() });

      if (next() < 0.7) {
        const sportId = next() < 0.8 ? pick(sports).id : undefined;
        const age = next() < 0.85 ? 3 + Math.floor(next() * 15) : undefined;
        const matches = activities.filter(
          ({ approvedVersion: v }) =>
            v !== null &&
            (sportId === undefined || v.sportId === sportId) &&
            (age === undefined || (v.minAge <= age && age <= v.maxAge)),
        );
        if (sportId !== undefined || age !== undefined) {
          events.push({
            type: 'SEARCH',
            occurredAt: at(),
            sportId,
            age,
            resultCount: matches.length,
            byFavouriteSports: false,
          });
        }
        for (const activity of matches.slice(0, 20)) {
          const fields = {
            activityId: activity.id,
            clubId: activity.clubId,
            sportId: activity.approvedVersion?.sportId,
          };
          events.push({ type: 'LISTING_IMPRESSION', occurredAt: at(), ...fields });
          if (next() < 0.15) {
            events.push({ type: 'DETAIL_VIEW', occurredAt: at(), fromResults: true, ...fields });
            if (next() < 0.15) {
              const channel = next() < 0.55 ? 'PHONE' : 'EMAIL';
              events.push({ type: 'CONTACT_CLICK', occurredAt: at(), channel, ...fields });
            }
          }
        }
      }
      if (next() < 0.12) {
        events.push({ type: 'FUNDING_INFO_VIEW', occurredAt: at() });
        if (funds.length > 0 && next() < 0.3) {
          events.push({ type: 'FUND_LINK_CLICK', occurredAt: at(), fundId: pick(funds).id });
        }
        if (next() < 0.25) events.push({ type: 'QUESTIONNAIRE_COMPLETED', occurredAt: at() });
      }
    }
  }

  for (let start = 0; start < events.length; start += 1000) {
    await prisma.statisticEvent.createMany({ data: events.slice(start, start + 1000) });
  }
  console.log(`Added ${events.length} SIMULATED statistic events for the last ${DAYS} days.`);
  console.log('Remove them with: npm run statistics:demo -- --remove');
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
