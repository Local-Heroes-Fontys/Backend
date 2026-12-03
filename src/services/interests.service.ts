import { AppError } from '../errors/AppError';
import * as activitiesRepository from '../repositories/activities.repository';
import * as childrenRepository from '../repositories/children.repository';
import type {
  ClubInterestRecord,
  ParentInterestRecord,
} from '../repositories/interests.repository';
import * as interestsRepository from '../repositories/interests.repository';
import * as parentsRepository from '../repositories/parents.repository';
import type { AuthenticatedRepresentative } from '../types/auth.types';
import type { PaginatedResponse } from '../types/common.types';
import type { ClubInterestResponse, ParentInterestResponse } from '../types/interests.types';
import type {
  CreateInterestInput,
  ListClubInterestsQuery,
} from '../validators/interests.validator';
import { isVisibleToParents, toActivityResponse } from './activities.service';

// A parent shows interest in an activity; the club of that activity sees it and follows up.
// For now the parent comes from the URL, like for children. Once parents can log in, a check is
// added that the logged-in parent is this parent.
// An interest is private data of a family, so someone else's interest is always a 404 (also for a
// club asking about an interest in another club's activity).

// ---------------------------------------------------------------------------
// Parent
// ---------------------------------------------------------------------------

export async function createInterest(
  parentId: number,
  { activityId, childId }: CreateInterestInput,
): Promise<ParentInterestResponse> {
  await assertParentExists(parentId);
  // A child of another parent: "not found", so we don't reveal that the child exists.
  if (childId !== null && !(await childrenRepository.findOwnChild(parentId, childId))) {
    throw new AppError(404, 'Child not found');
  }
  // Only for activities the parent can actually see.
  const activity = await activitiesRepository.findActivityById(activityId);
  if (!activity || !isVisibleToParents(activity)) {
    throw new AppError(404, 'Activity not found');
  }

  const interest = (await interestsRepository.interestExists(parentId, activityId, childId))
    ? null
    : await interestsRepository.createInterest(parentId, activityId, childId);
  if (!interest) {
    throw new AppError(409, 'You have already shown interest in this activity');
  }
  return toParentInterestResponse(interest);
}

export async function listParentInterests(parentId: number): Promise<ParentInterestResponse[]> {
  await assertParentExists(parentId);
  const interests = await interestsRepository.findParentInterests(parentId);
  return interests.map(toParentInterestResponse);
}

/** Withdraws the interest: the club no longer sees it. */
export async function deleteInterest(parentId: number, id: number): Promise<void> {
  await assertParentExists(parentId);
  if (!(await interestsRepository.deleteOwnInterest(parentId, id))) {
    throw interestNotFound();
  }
}

// ---------------------------------------------------------------------------
// Club
// ---------------------------------------------------------------------------

/** Interests in the activities of the representative's own club, newest first. */
export async function listClubInterests(
  { page, pageSize, status, activityId }: ListClubInterestsQuery,
  representative: AuthenticatedRepresentative,
): Promise<PaginatedResponse<ClubInterestResponse>> {
  const { interests, total } = await interestsRepository.findClubInterests({
    // The club comes from the logged-in representative, never from the request.
    clubId: representative.clubId,
    status,
    activityId,
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return {
    data: interests.map(toClubInterestResponse),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

export async function updateInterestStatus(
  id: number,
  status: ClubInterestRecord['status'],
  representative: AuthenticatedRepresentative,
): Promise<ClubInterestResponse> {
  const interest = await interestsRepository.updateClubInterestStatus(
    id,
    representative.clubId,
    status,
  );
  if (!interest) throw interestNotFound();
  return toClubInterestResponse(interest);
}

// ---------------------------------------------------------------------------

async function assertParentExists(parentId: number) {
  if (!(await parentsRepository.findParentById(parentId))) {
    throw new AppError(404, 'Parent not found');
  }
}

function interestNotFound() {
  return new AppError(404, 'Interest not found');
}

function toParentInterestResponse(interest: ParentInterestRecord): ParentInterestResponse {
  const { child } = interest;
  return {
    id: interest.id,
    status: interest.status,
    createdAt: interest.createdAt.toISOString(),
    activity: toActivityResponse(interest.activity),
    child: child && { id: child.id, name: child.name, birthYear: child.birthYear },
  };
}

function toClubInterestResponse(interest: ClubInterestRecord): ClubInterestResponse {
  const { child } = interest;
  return {
    id: interest.id,
    status: interest.status,
    createdAt: interest.createdAt.toISOString(),
    activity: { id: interest.activity.id, name: interest.activity.name },
    parent: { email: interest.parent.email },
    child: child && { name: child.name, birthYear: child.birthYear },
  };
}
