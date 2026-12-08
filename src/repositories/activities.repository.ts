import { prisma } from '../db/prisma';
import type { Prisma } from '../generated/prisma/client';
import type { ApprovalStatus } from '../generated/prisma/enums';
import type { ActivityData } from '../types/activities.types';

// An activity's content lives in versions (see `ActivityVersion` in schema.prisma). It has at most
// two: the APPROVED one and a newer one that waits for a review, which is never APPROVED. The
// newest version is what the club, the administrator and (once it is approved) parents see.

/** Only the newest version: a version id is never reused, so the highest id is the newest. */
export const newestVersionOnly = { orderBy: { id: 'desc' }, take: 1 } as const;

// Every query returns the activity with its club and its newest version (with sport, time slots
// and cost items), so the service can always build the same response.
export const activityInclude = {
  club: true,
  versions: {
    ...newestVersionOnly,
    include: {
      sport: true,
      // MySQL sorts an ENUM column in the order of its values, so MONDAY comes first.
      schedules: { orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { id: 'asc' }] },
      costItems: { orderBy: { id: 'asc' } },
    },
  },
} satisfies Prisma.ActivityInclude;

export type ActivityWithRelations = Prisma.ActivityGetPayload<{ include: typeof activityInclude }>;

/**
 * What parents may see: an activity whose newest version is APPROVED, of an APPROVED club that is
 * not blocked. All versions APPROVED means there is only one, the approved one; while a change waits
 * for a review, the activity disappears. Used by every list that shows activities to parents (saved
 * activities, interests), so unreviewed text never reaches them.
 */
export const visibleToParentsWhere = {
  versions: { every: { approvalStatus: 'APPROVED' } },
  club: { approvalStatus: 'APPROVED', blockedAt: null },
} satisfies Prisma.ActivityWhereInput;

interface ActivityFilters {
  /** Any of these sports (one chosen sport, or a child's favourites). */
  sportIds?: number[];
  clubId?: number;
  age?: number;
  approvalStatus?: ApprovalStatus;
  /** True for the public list: only activities of approved clubs. */
  onlyApprovedClubs?: boolean;
  skip: number;
  take: number;
}

export async function findActivities({
  sportIds,
  clubId,
  age,
  approvalStatus,
  onlyApprovedClubs,
  skip,
  take,
}: ActivityFilters) {
  // Prisma ignores `undefined` values, so a filter that was not given is simply skipped.
  // The age filter keeps activities where minAge <= age <= maxAge.
  const where: Prisma.ActivityWhereInput = {
    clubId,
    club: onlyApprovedClubs ? visibleToParentsWhere.club : undefined,
    ...newestVersionWhere({
      sportId: sportIds && { in: sportIds },
      minAge: { lte: age },
      maxAge: { gte: age },
      approvalStatus,
    }),
  };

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
 * so this uses the rule above: the newest version is the one that is not APPROVED when there is
 * one, otherwise the approved one (then all versions are APPROVED).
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
 * that still waits for a review (or was sent back) is replaced by it. The approved version stays,
 * so a rejection can bring it back; parents don't see it while the new version waits.
 */
export async function updateOwnActivity(
  id: number,
  clubId: number,
  data: ActivityData,
): Promise<ActivityWithRelations | null> {
  return prisma.$transaction(async (tx) => {
    if (!(await lockActivity(tx, id, clubId))) return null;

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

/**
 * Records an administrator's decision and note (null removes an earlier note) on the newest
 * version. Returns null when the activity doesn't exist.
 * - APPROVED: this version becomes the approved one, and the old approved version is deleted.
 * - REJECTED for a change to an approved activity: the change is deleted, so the approved version
 *   is the newest again and parents see it. The note goes with the change.
 * - NEEDS_CHANGES for such a change: the approved version is kept until the final decision.
 * - Any other decision about the only version (new, or the approved one itself): only that
 *   version changes, and an approved activity goes offline.
 */
export async function reviewActivity(
  id: number,
  approvalStatus: Exclude<ApprovalStatus, 'PENDING'>,
  reviewNote: string | null,
  administratorId: number,
): Promise<ActivityWithRelations | null> {
  return prisma.$transaction(async (tx) => {
    if (!(await lockActivity(tx, id))) return null;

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

    let approvedVersionId = activity.approvedVersionId;
    if (isChange && approvalStatus === 'REJECTED') {
      await tx.activityVersion.delete({ where: { id: newestId } });
    } else {
      await tx.activityVersion.update({ where: { id: newestId }, data: decision });
      if (approvalStatus === 'APPROVED') approvedVersionId = newestId;
      else if (!isChange) approvedVersionId = null;
    }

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
 * Locks the activity's row until the transaction ends (SELECT ... FOR UPDATE) and returns whether it
 * exists (and belongs to the club, when one is given). A second edit or review of the same activity
 * waits here, so two requests at the same time can never leave two waiting versions or decide about
 * a version that the other one just replaced.
 */
async function lockActivity(
  tx: Prisma.TransactionClient,
  id: number,
  clubId?: number,
): Promise<boolean> {
  const rows =
    clubId === undefined
      ? await tx.$queryRaw<unknown[]>`SELECT id FROM activities WHERE id = ${id} FOR UPDATE`
      : await tx.$queryRaw<
          unknown[]
        >`SELECT id FROM activities WHERE id = ${id} AND clubId = ${clubId} FOR UPDATE`;
  return rows.length === 1;
}

/** A new PENDING version with its time slots and cost items, for a nested create. */
function versionData({ schedules, costItems, ...fields }: ActivityData) {
  return { ...fields, schedules: { create: schedules }, costItems: { create: costItems } };
}
