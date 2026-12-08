import { AppError } from '../errors/AppError';
import * as activitiesRepository from '../repositories/activities.repository';
import type { ActivityWithRelations } from '../repositories/activities.repository';
import * as sportsRepository from '../repositories/sports.repository';
import * as childrenRepository from '../repositories/children.repository';
import type { ActivityListResponse, ActivityResponse } from '../types/activities.types';
import type {
  Authenticated,
  AuthenticatedAdministrator,
  AuthenticatedRepresentative,
} from '../types/auth.types';
import type { PaginatedResponse } from '../types/common.types';
import type {
  ActivityInput,
  ListActivitiesQuery,
  OwnActivitiesQuery,
} from '../validators/activities.validator';
import type { ActivityReviewInput, AdminListActivitiesQuery } from '../validators/admin.validator';
import { childAge } from './children.service';

// NOTE: the list returns the full activity (description, club contact, all cost items) for every
// item. That keeps this example simple. Later, when the frontend knows what its cards show, add a
// smaller summary response for the list and keep the full response for GET /activities/:id.
// Parents only see an activity when both the activity AND its club are APPROVED.

/** How many activities a visitor without an account sees (BPMN v3: "first two visible"). */
export const PREVIEW_SIZE = 2;

/**
 * The public list: only approved activities of approved clubs. A visitor (no account) gets a
 * preview: the first PREVIEW_SIZE matches and the total, never the rest, so a blurred list in the
 * frontend really hides it. With `childId` a parent sees the activities for that child's age and
 * favourite sports.
 */
export async function listActivities(
  { childId, ...query }: ListActivitiesQuery,
  account: Authenticated | undefined,
): Promise<ActivityListResponse> {
  if (!account) {
    if (childId !== undefined) throw new AppError(401, 'Log in as a parent to filter for a child');
    const page = await findActivitiesPage(
      { ...query, page: 1, pageSize: PREVIEW_SIZE, approvalStatus: 'APPROVED' },
      true,
    );
    return { ...page, preview: true };
  }

  const filters = childId === undefined ? {} : await childFilters(childId, account);
  const page = await findActivitiesPage({ ...query, ...filters, approvalStatus: 'APPROVED' }, true);
  return { ...page, preview: false };
}

/**
 * The child's age and favourite sports as list filters. A sport the parent picks in the filter wins
 * over the favourites; without favourites every sport is shown.
 */
async function childFilters(
  childId: number,
  account: Authenticated,
): Promise<{ age: number; sportIds?: number[] }> {
  if (account.role !== 'parent') {
    throw new AppError(401, 'Log in as a parent to filter for a child');
  }
  const child = await childrenRepository.findOwnChild(account.id, childId);
  // Another parent's child is "not found" too, so we don't reveal that it exists.
  if (!child) throw new AppError(404, 'Child not found');
  const sportIds = child.favouriteSports.map((favourite) => favourite.sportId);
  return { age: childAge(child), sportIds: sportIds.length > 0 ? sportIds : undefined };
}

/**
 * The public details, only for a logged-in account (visitors are asked to sign up first). Anything
 * parents may not see yet is a 404, as if it doesn't exist.
 */
export async function getActivity(id: number): Promise<ActivityResponse> {
  const activity = await activitiesRepository.findActivityById(id);
  if (!activity || !isVisibleToParents(activity)) {
    throw new AppError(404, 'Activity not found');
  }
  return toActivityResponse(activity);
}

/**
 * True when parents may see the activity: its newest version AND its club are approved, and the club
 * is not blocked. A change that waits for a review is the newest version, so it hides the activity.
 * Keep in step with `visibleToParentsWhere` in activities.repository.ts.
 */
export function isVisibleToParents(activity: ActivityWithRelations): boolean {
  return (
    newestVersion(activity).approvalStatus === 'APPROVED' &&
    activity.club.approvalStatus === 'APPROVED' &&
    activity.club.blockedAt === null
  );
}

/**
 * For a representative: all activities of their own club, also PENDING and REJECTED ones, so the
 * club can follow its submissions. The club comes from the token.
 */
export function listOwnActivities(
  query: OwnActivitiesQuery,
  representative: AuthenticatedRepresentative,
): Promise<PaginatedResponse<ActivityResponse>> {
  return findActivitiesPage({ ...query, clubId: representative.clubId }, false);
}

/** For administrators: activities with any status, or only the given one (e.g. PENDING). */
export function listActivitiesForAdmin(
  query: AdminListActivitiesQuery,
): Promise<PaginatedResponse<ActivityResponse>> {
  return findActivitiesPage(query, false);
}

/** For administrators: any activity, whatever its status or its club's status. */
export async function getActivityForAdmin(id: number): Promise<ActivityResponse> {
  const activity = await activitiesRepository.findActivityById(id);
  if (!activity) {
    throw new AppError(404, 'Activity not found');
  }
  return toActivityResponse(activity);
}

/**
 * Approves or rejects an activity, or sends it back with a note (NEEDS_CHANGES). An approved
 * activity of a club that is not approved stays hidden until the club is approved too.
 * Rejecting a change to an approved activity restores the last approved version, which is
 * APPROVED again (see reviewActivity in the repository).
 */
export async function reviewActivity(
  id: number,
  { approvalStatus, reviewNote }: ActivityReviewInput,
  administrator: AuthenticatedAdministrator,
): Promise<ActivityResponse> {
  const activity = await activitiesRepository.reviewActivity(
    id,
    approvalStatus,
    reviewNote,
    administrator.id,
  );
  if (!activity) {
    throw new AppError(404, 'Activity not found');
  }
  return toActivityResponse(activity);
}

export async function createActivity(
  input: ActivityInput,
  representative: AuthenticatedRepresentative,
): Promise<ActivityResponse> {
  await assertSportExists(input.sportId);
  // The club comes from the logged-in representative, never from the request body.
  const activity = await activitiesRepository.createActivity(representative.clubId, input);
  return toActivityResponse(activity);
}

/**
 * Replaces the activity. It goes back to PENDING (also after NEEDS_CHANGES: this is how the club
 * sends it again): an administrator has to review the changes. The changes are a new version; the
 * last approved version is kept, so a rejected change can be undone.
 */
export async function updateActivity(
  id: number,
  input: ActivityInput,
  representative: AuthenticatedRepresentative,
): Promise<ActivityResponse> {
  await assertSportExists(input.sportId);
  const activity = await activitiesRepository.updateOwnActivity(id, representative.clubId, input);
  if (!activity) {
    throw await notFoundOrForbidden(id);
  }
  return toActivityResponse(activity);
}

export async function deleteActivity(
  id: number,
  representative: AuthenticatedRepresentative,
): Promise<void> {
  const deleted = await activitiesRepository.deleteOwnActivity(id, representative.clubId);
  if (!deleted) {
    throw await notFoundOrForbidden(id);
  }
}

async function findActivitiesPage(
  {
    page,
    pageSize,
    sportId,
    sportIds,
    clubId,
    age,
    approvalStatus,
  }: AdminListActivitiesQuery & { sportIds?: number[] },
  onlyApprovedClubs: boolean,
): Promise<PaginatedResponse<ActivityResponse>> {
  const { activities, total } = await activitiesRepository.findActivities({
    // A sport chosen in the filter wins over a child's favourite sports.
    sportIds: sportId !== undefined ? [sportId] : sportIds,
    clubId,
    age,
    approvalStatus,
    onlyApprovedClubs,
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return {
    data: activities.map(toActivityResponse),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

/**
 * Called only after an update or delete matched nothing, to pick the right error:
 * 404 if the activity doesn't exist, 403 if it exists but belongs to another club.
 */
async function notFoundOrForbidden(id: number): Promise<AppError> {
  const activity = await activitiesRepository.findActivityById(id);
  return activity
    ? new AppError(403, 'You can only change activities of your own club')
    : new AppError(404, 'Activity not found');
}

// Clubs choose from the existing sports. They can never create a new one through an activity.
async function assertSportExists(sportId: number) {
  const sport = await sportsRepository.findSportById(sportId);
  if (!sport) {
    throw new AppError(400, `Sport ${sportId} does not exist`);
  }
}

/**
 * The content to show: the newest version, the only one `activityInclude` loads. An activity always
 * has one (see activities.repository.ts).
 */
function newestVersion(activity: ActivityWithRelations) {
  return activity.versions[0];
}

/**
 * Turns the database record into the API response (DTO). The content and the decision come from
 * the newest version; the id and the dates from the activity, so they stay the same for every
 * version.
 */
export function toActivityResponse(activity: ActivityWithRelations): ActivityResponse {
  const { club } = activity;
  const version = newestVersion(activity);
  const { sport } = version;
  return {
    id: activity.id,
    name: version.name,
    description: version.description,
    sport: { id: sport.id, name: sport.name },
    club: {
      id: club.id,
      name: club.name,
      address: club.address,
      contactName: club.contactName,
      contactPhone: club.contactPhone,
      contactEmail: club.contactEmail,
    },
    minAge: version.minAge,
    maxAge: version.maxAge,
    locationType: version.locationType,
    location: version.location,
    schedules: version.schedules.map((slot) => ({
      id: slot.id,
      dayOfWeek: slot.dayOfWeek,
      startTime: slot.startTime,
      endTime: slot.endTime,
    })),
    costItems: version.costItems.map((item) => ({
      id: item.id,
      type: item.type,
      // Prisma returns DECIMAL columns as Decimal objects. toFixed(2) gives an exact string.
      amount: item.amount.toFixed(2),
      frequency: item.frequency,
    })),
    approvalStatus: version.approvalStatus,
    reviewNote: version.reviewNote,
    createdAt: activity.createdAt.toISOString(),
    updatedAt: activity.updatedAt.toISOString(),
  };
}
