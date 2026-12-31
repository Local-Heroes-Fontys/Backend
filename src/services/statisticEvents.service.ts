import { AppError } from '../errors/AppError';
import * as childrenRepository from '../repositories/children.repository';
import * as fundsRepository from '../repositories/funds.repository';
import * as sportsRepository from '../repositories/sports.repository';
import * as statisticsRepository from '../repositories/statistics.repository';
import type { StatisticEventData } from '../repositories/statistics.repository';
import type { Authenticated } from '../types/auth.types';
import type { RecordedEventsResponse } from '../types/statistics.types';
import type { StatisticEventInput } from '../validators/statistics.validator';
import { childAge } from './children.service';

// Recording what visitors and parents do, for the administrators' statistics (docs/statistics.md).
// An event never says who did it: no account, no session, no IP address is stored.

/**
 * Browsers that are programs (search engines, monitoring, test tools) would count as visits. Their
 * events are ignored ("separate known automated traffic"). A person can't be recognised from this.
 */
const AUTOMATED_USER_AGENT = /bot|crawl|spider|slurp|headless|lighthouse|pingdom|uptime/i;

/**
 * Stores one event from the browser. Events of club representatives and administrators are ignored
 * (`recorded: 0`): the numbers are about families, and the team looking at its own pages would
 * inflate them. A detail view or contact click on an activity parents can't see is a 404, like the
 * activity itself; activities in a results page that are no longer visible are skipped.
 */
export async function recordEvent(
  input: StatisticEventInput,
  account: Authenticated | undefined,
  userAgent: string | undefined,
): Promise<RecordedEventsResponse> {
  if (account && account.role !== 'parent') return { recorded: 0 };
  if (userAgent && AUTOMATED_USER_AGENT.test(userAgent)) return { recorded: 0 };
  const events = await toEvents(input, account);
  return { recorded: await statisticsRepository.createEvents(events) };
}

/**
 * The Jeugdfonds questionnaire was finished (F3). Called by the eligibility service; only the fact
 * is stored, never the answers or the result.
 */
export async function recordQuestionnaireCompleted(): Promise<void> {
  await statisticsRepository.createEvents([{ type: 'QUESTIONNAIRE_COMPLETED' }]);
}

async function toEvents(
  input: StatisticEventInput,
  account: Authenticated | undefined,
): Promise<StatisticEventData[]> {
  switch (input.type) {
    case 'VISIT':
    case 'FUNDING_INFO_VIEW':
      return [{ type: input.type }];
    case 'SEARCH':
      return [await toSearchEvent(input, account)];
    case 'LISTING_IMPRESSION': {
      const activities = await statisticsRepository.findVisibleActivities([
        ...new Set(input.activityIds),
      ]);
      return activities.map((activity) => ({
        type: 'LISTING_IMPRESSION',
        activityId: activity.id,
        clubId: activity.clubId,
        sportId: activity.approvedVersion?.sportId,
      }));
    }
    case 'DETAIL_VIEW':
      return [
        {
          ...(await activityFields(input.activityId)),
          type: input.type,
          fromResults: input.fromResults,
        },
      ];
    case 'CONTACT_CLICK':
      return [
        { ...(await activityFields(input.activityId)), type: input.type, channel: input.channel },
      ];
    case 'FUND_LINK_CLICK': {
      if (!(await fundsRepository.findFundById(input.fundId))) {
        throw new AppError(404, 'Fund not found');
      }
      return [{ type: input.type, fundId: input.fundId }];
    }
  }
}

/** The activity, its club and its sport, when parents may see it; otherwise "not found". */
async function activityFields(activityId: number) {
  const [activity] = await statisticsRepository.findVisibleActivities([activityId]);
  if (!activity) throw new AppError(404, 'Activity not found');
  return { activityId, clubId: activity.clubId, sportId: activity.approvedVersion?.sportId };
}

/**
 * A search. With the child filter only the child's age is stored, never the child; the same rules
 * as the activity list (a parent's own child only, another child is "not found").
 */
async function toSearchEvent(
  input: Extract<StatisticEventInput, { type: 'SEARCH' }>,
  account: Authenticated | undefined,
): Promise<StatisticEventData> {
  if (input.sportId !== undefined && !(await sportsRepository.findSportById(input.sportId))) {
    throw new AppError(400, `Sport ${input.sportId} does not exist`);
  }
  let age = input.age;
  let byFavouriteSports = false;
  if (input.childId !== undefined) {
    if (account?.role !== 'parent') {
      throw new AppError(401, 'Log in as a parent to filter for a child');
    }
    const child = await childrenRepository.findOwnChild(account.id, input.childId);
    if (!child) throw new AppError(404, 'Child not found');
    age = childAge(child);
    // Without a chosen sport the list shows the child's favourite sports (activities.service.ts).
    byFavouriteSports = input.sportId === undefined && child.favouriteSports.length > 0;
  }
  return {
    type: 'SEARCH',
    sportId: input.sportId,
    age,
    resultCount: input.resultCount,
    byFavouriteSports,
  };
}
