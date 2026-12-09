import { prisma } from '../db/prisma';
import type { Prisma } from '../generated/prisma/client';
import type { ApprovalStatus } from '../generated/prisma/enums';
import type { ActivityData } from '../types/activities.types';

// An activity's content lives in versions (see `ActivityVersion` in schema.prisma). It has at most
// two: the APPROVED one and a newer one from the club, which is never APPROVED (it waits for a
// review, or was sent back or rejected). The club and the administrator see the newest version;
// parents see the approved one.

/** Only the newest version: a version id is never reused, so the highest id is the newest. */
export const newestVersionOnly = { orderBy: { id: 'desc' }, take: 1 } as const;

const versionInclude = {
  sport: true,
  // MySQL sorts an ENUM column in the order of its values, so MONDAY comes first.
  schedules: { orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { id: 'asc' }] },
  costItems: { orderBy: { id: 'asc' } },
} satisfies Prisma.ActivityVersionInclude;

// Every query returns the activity with its club, its newest version and its approved version
// (each with sport, time slots and cost items), so the service can build the response for the club
// and the administrator as well as for parents. Often both are the same version.
export const activityInclude = {
  club: true,
  versions: { ...newestVersionOnly, include: versionInclude },
  approvedVersion: { include: versionInclude },
} satisfies Prisma.ActivityInclude;

export type ActivityWithRelations = Prisma.ActivityGetPayload<{ include: typeof activityInclude }>;

/**
 * What parents may see: an activity with an approved version, no change that waits for a review
 * (PENDING, or NEEDS_CHANGES while the club works on it), of an APPROVED club that is not blocked.
 * A rejected change doesn't hide it: parents see the approved version again. Used by every list
 * that shows activities to parents (saved activities, interests), so unreviewed text never reaches
 * them. Keep in step with `isVisibleToParents` in activities.service.ts.
 */
export const visibleToParentsWhere = {
  approvedVersionId: { not: null },
  versions: { none: { approvalStatus: { in: ['PENDING', 'NEEDS_CHANGES'] } } },
  club: { approvalStatus: 'APPROVED', blockedAt: null },
} satisfies Prisma.ActivityWhereInput;

interface ActivityFilters {
  /** Any of these sports (one chosen sport, or a child's favourites). */
  sportIds?: number[];
  clubId?: number;
  age?: number;
  /** Only for the club's and the administrator's lists (the newest version's status). */
  approvalStatus?: ApprovalStatus;
  /** True for the public list: only what parents may see, filtered on the approved version. */
  forParents?: boolean;
  skip: number;
  take: number;
}

export async function findActivities({
  sportIds,
  clubId,
  age,
  approvalStatus,
  forParents,
  skip,
  take,
}: ActivityFilters) {
  // Prisma ignores `undefined` values, so a filter that was not given is simply skipped.
  // The age filter keeps activities where minAge <= age <= maxAge.
  const content: Prisma.ActivityVersionWhereInput = {
    sportId: sportIds && { in: sportIds },
    minAge: { lte: age },
    maxAge: { gte: age },
  };
  const where: Prisma.ActivityWhereInput = forParents
    ? { ...visibleToParentsWhere, clubId, approvedVersion: { is: content } }
    : { clubId, ...newestVersionWhere({ ...content, approvalStatus }) };

  // $transaction with an array runs both queries on the same snapshot, so `total` matches the page.
  const [activities, total] = await prisma.$transaction([
    prisma.activity.findMany({
      where,
      include: activityInclude,
      orderBy: { id: 'asc' },
      skip,
      take,
    }),
    prisma.activity.count({ where }),
  ]);
  return { activities, total };
}

/**
 * Activities whose newest version matches the filter. Prisma can't ask for "the newest" in a filter,
 * so this uses the rule at the top: the newest version is the one that is not APPROVED when there is
 * one, otherwise the approved one (then all versions are APPROVED). Only the code keeps that rule
 * (at most two versions, the non-approved one is the newest); if more versions are ever allowed,
 * this filter has to change.
 */
function newestVersionWhere(filter: Prisma.ActivityVersionWhereInput): Prisma.ActivityWhereInput {
  return {
    OR: [
      { versions: { some: { AND: [filter, { approvalStatus: { not: 'APPROVED' } }] } } },
      { versions: { every: { approvalStatus: 'APPROVED' } }, approvedVersion: { is: filter } },
    ],
  };
}

export function findActivityById(id: number) {
  return prisma.activity.findUnique({ where: { id }, include: activityInclude });
}

// A "nested write" (`versions: { create: ... }`) saves the activity with its first version, time
// slots and cost items in one database transaction: either everything is saved, or nothing is.
export function createActivity(clubId: number, data: ActivityData) {
  return prisma.activity.create({
    data: { clubId, versions: { create: versionData(data) } },
    include: activityInclude,
  });
}

// The update and delete below only match a row when BOTH the id and the club are right. The
// ownership check and the write happen in one transaction (the update) or one operation (the
// delete), so nothing can change in between. They return null/false when no row matched; the
// service then decides between 404 and 403.

/**
 * PUT saves the club's content as a new PENDING version: it has not been reviewed yet. A version
 * that still waits for a review (or was sent back or rejected) is replaced by it. The approved
 * version stays, so parents see it again when the change is rejected; they don't see the activity
 * while the new version waits.
 */
export async function updateOwnActivity(
  id: number,
  clubId: number,
  data: ActivityData,
): Promise<ActivityWithRelations | null> {
  return prisma.$transaction(async (tx) => {
    if (!(await lockActivity(tx, { id, clubId }))) return null;

    await tx.activityVersion.deleteMany({
      where: { activityId: id, approvalStatus: { not: 'APPROVED' } },
    });
    return tx.activity.update({
      where: { id },
      data: { versions: { create: versionData(data) } },
      include: activityInclude,
    });
  });
}

// The versions, time slots, cost items, saved entries and interests are removed by the database
// itself (ON DELETE CASCADE in the schema).
export async function deleteOwnActivity(id: number, clubId: number): Promise<boolean> {
  const { count } = await prisma.activity.deleteMany({ where: { id, clubId } });
  return count === 1;
}

interface ReviewDecision {
  approvalStatus: Exclude<ApprovalStatus, 'PENDING'>;
  reviewNote: string | null;
  /** The activity's `updatedAt` the administrator saw when deciding. */
  updatedAt: Date;
}

/**
 * Records an administrator's decision and note (null removes an earlier note) on the newest
 * version. The decision always stays on that version, so the club sees it and who made it.
 * - APPROVED: this version becomes the approved one, and the old approved version is deleted.
 * - REJECTED or NEEDS_CHANGES for a change to an approved activity: the approved version stays,
 *   and parents see it again after a rejection.
 * - Any other decision about the only version (new, or the approved one itself): an approved
 *   activity goes offline.
 * Returns 'changed' when the activity changed since the administrator saw it (the decision could
 * be about a version they never saw), and 'not-found' when it doesn't exist.
 */
export async function reviewActivity(
  id: number,
  { approvalStatus, reviewNote, updatedAt }: ReviewDecision,
  administratorId: number,
): Promise<ActivityWithRelations | 'changed' | 'not-found'> {
  return prisma.$transaction(async (tx) => {
    // Matching on `updatedAt` while locking makes the check and the decision one step: nothing can
    // change in between.
    if (!(await lockActivity(tx, { id, updatedAt }))) {
      return (await tx.activity.count({ where: { id } })) === 1 ? 'changed' : 'not-found';
    }

    const activity = await tx.activity.findUniqueOrThrow({
      where: { id },
      select: { approvedVersionId: true, versions: { ...newestVersionOnly, select: { id: true } } },
    });
    // An activity always has a version: it is created with one, and an edit replaces one with
    // another in the same transaction.
    const newestId = activity.versions[0].id;
    const isChange = activity.approvedVersionId !== null && activity.approvedVersionId !== newestId;
    const decision = {
      approvalStatus,
      reviewNote,
      reviewedById: administratorId,
      reviewedAt: new Date(),
    };

    await tx.activityVersion.update({ where: { id: newestId }, data: decision });
    let approvedVersionId = activity.approvedVersionId;
    if (approvalStatus === 'APPROVED') approvedVersionId = newestId;
    else if (!isChange) approvedVersionId = null;

    const reviewed = await tx.activity.update({
      where: { id },
      data: { approvedVersionId },
      include: activityInclude,
    });
    if (approvalStatus === 'APPROVED') {
      // "If the new one is approved, delete the old one": nothing points to it any more.
      await tx.activityVersion.deleteMany({ where: { activityId: id, id: { not: newestId } } });
    }
    return reviewed;
  });
}

/**
 * Locks the activity's row until the transaction ends (an UPDATE locks it like SELECT ... FOR
 * UPDATE) and returns whether it exists (and belongs to the club, or still has the given
 * `updatedAt`, when one is given). It also sets `updatedAt`, which a nested write alone doesn't
 * change. A second edit or review of the same activity waits here, so two requests at the same time
 * can never leave two waiting versions.
 */
async function lockActivity(
  tx: Prisma.TransactionClient,
  where: { id: number; clubId?: number; updatedAt?: Date },
): Promise<boolean> {
  // The database counts a matched row even when the new value equals the old one, so a match is
  // always 1.
  const { count } = await tx.activity.updateMany({ where, data: { updatedAt: new Date() } });
  return count === 1;
}

/** A new PENDING version with its time slots and cost items, for a nested create. */
function versionData({ schedules, costItems, ...fields }: ActivityData) {
  return { ...fields, schedules: { create: schedules }, costItems: { create: costItems } };
}
