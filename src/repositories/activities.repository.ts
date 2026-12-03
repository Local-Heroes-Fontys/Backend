import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { ApprovalStatus } from '../generated/prisma/enums';
import type { ActivityData } from '../types/activities.types';

// Every query returns the activity together with its sport, club, time slots and cost items,
// so the service can always build the same response.
export const activityInclude = {
  sport: true,
  club: true,
  // MySQL sorts an ENUM column in the order of its values, so MONDAY comes first.
  schedules: { orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }, { id: 'asc' }] },
  costItems: { orderBy: { id: 'asc' } },
} satisfies Prisma.ActivityInclude;

export type ActivityWithRelations = Prisma.ActivityGetPayload<{ include: typeof activityInclude }>;

/**
 * What parents may see: an APPROVED activity of an APPROVED club that is not blocked. A changed
 * activity is PENDING again, so it disappears until an administrator approves the change. Used by every list that
 * shows activities to parents (saved activities, interests), so unreviewed text never reaches them.
 */
export const visibleToParentsWhere = {
  approvalStatus: 'APPROVED',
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
    sportId: sportIds && { in: sportIds },
    clubId,
    minAge: { lte: age },
    maxAge: { gte: age },
    approvalStatus,
    club: onlyApprovedClubs ? visibleToParentsWhere.club : undefined,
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

export function findActivityById(id: number) {
  return prisma.activity.findUnique({ where: { id }, include: activityInclude });
}

// A "nested write" (`costItems: { create: ... }`) saves the activity with all its time slots and
// cost items in one database transaction: either everything is saved, or nothing is.
export function createActivity(clubId: number, { schedules, costItems, ...fields }: ActivityData) {
  return prisma.activity.create({
    data: { ...fields, clubId, schedules: { create: schedules }, costItems: { create: costItems } },
    include: activityInclude,
  });
}

// The update and delete below only match a row when BOTH the id and the club are right. The
// ownership check and the write are therefore one database operation, so nothing can change in
// between. They return null/false when no row matched; the service then decides between 404 and 403.

// PUT replaces the time slots and cost items: delete all existing ones, then create the submitted
// ones.
// This is also one transaction, so a failure never leaves the activity half-updated.
// The changed activity has not been reviewed yet, so it goes back to PENDING.
export async function updateOwnActivity(
  id: number,
  clubId: number,
  { schedules, costItems, ...fields }: ActivityData,
): Promise<ActivityWithRelations | null> {
  try {
    return await prisma.activity.update({
      where: { id, clubId },
      data: {
        ...fields,
        approvalStatus: 'PENDING',
        reviewedById: null,
        reviewedAt: null,
        // The old note was about the old version; the club has now answered it.
        reviewNote: null,
        schedules: { deleteMany: {}, create: schedules },
        costItems: { deleteMany: {}, create: costItems },
      },
      include: activityInclude,
    });
  } catch (err) {
    if (isRecordNotFound(err)) return null;
    throw err;
  }
}

// The time slots, cost items, saved entries and interests are removed by the database itself (ON DELETE CASCADE in the schema).
export async function deleteOwnActivity(id: number, clubId: number): Promise<boolean> {
  const { count } = await prisma.activity.deleteMany({ where: { id, clubId } });
  return count === 1;
}

/**
 * Records an administrator's decision and note (null removes an earlier note). Returns null when the
 * activity doesn't exist.
 */
export async function reviewActivity(
  id: number,
  approvalStatus: Exclude<ApprovalStatus, 'PENDING'>,
  reviewNote: string | null,
  administratorId: number,
): Promise<ActivityWithRelations | null> {
  try {
    return await prisma.activity.update({
      where: { id },
      data: { approvalStatus, reviewNote, reviewedById: administratorId, reviewedAt: new Date() },
      include: activityInclude,
    });
  } catch (err) {
    if (isRecordNotFound(err)) return null;
    throw err;
  }
}

// P2025 is Prisma's error code for "the record to update was not found".
function isRecordNotFound(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';
}
