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
// ownership check and the write happen in one transaction (the update) or one operation (the
// delete), so nothing can change in between. They return null/false when no row matched; the
// service then decides between 404 and 403.

// PUT replaces the time slots and cost items: delete all existing ones, then create the submitted
// ones.
// This is also one transaction, so a failure never leaves the activity half-updated.
// The changed activity has not been reviewed yet, so it goes back to PENDING. When it was APPROVED,
// its approved content is first copied to `approvedCopy`, so a rejection can restore it. A later
// edit before the review keeps that copy: it is the last version an administrator approved.
export async function updateOwnActivity(
  id: number,
  clubId: number,
  { schedules, costItems, ...fields }: ActivityData,
): Promise<ActivityWithRelations | null> {
  return prisma.$transaction(async (tx) => {
    await lockActivity(tx, id);
    const current = await tx.activity.findFirst({
      where: { id, clubId },
      include: activityInclude,
    });
    if (!current) return null;

    return tx.activity.update({
      where: { id },
      data: {
        ...fields,
        approvalStatus: 'PENDING',
        reviewedById: null,
        reviewedAt: null,
        // The old note was about the old version; the club has now answered it.
        reviewNote: null,
        // undefined leaves an existing copy as it is.
        approvedCopy: current.approvalStatus === 'APPROVED' ? copyOf(current) : undefined,
        schedules: { deleteMany: {}, create: schedules },
        costItems: { deleteMany: {}, create: costItems },
      },
      include: activityInclude,
    });
  });
}

// The time slots, cost items, saved entries and interests are removed by the database itself (ON DELETE CASCADE in the schema).
export async function deleteOwnActivity(id: number, clubId: number): Promise<boolean> {
  const { count } = await prisma.activity.deleteMany({ where: { id, clubId } });
  return count === 1;
}

/**
 * Records an administrator's decision and note (null removes an earlier note). Returns null when the
 * activity doesn't exist. When the activity is a change to an approved activity (it has an
 * `approvedCopy`):
 * - APPROVED: the change is accepted, so the copy is no longer needed and is removed.
 * - REJECTED: the copy is put back and the activity is APPROVED again, so parents see the last
 *   approved content instead of nothing. It gets no note: an approved activity never has one
 *   (CHECK constraint in *_bpmn_v3_children_contact_review).
 * - NEEDS_CHANGES: the copy is kept until the final decision.
 */
export async function reviewActivity(
  id: number,
  approvalStatus: Exclude<ApprovalStatus, 'PENDING'>,
  reviewNote: string | null,
  administratorId: number,
): Promise<ActivityWithRelations | null> {
  return prisma.$transaction(async (tx) => {
    if (!(await lockActivity(tx, id))) return null;

    const { approvedCopy } = await tx.activity.findUniqueOrThrow({
      where: { id },
      select: { approvedCopy: true },
    });
    const decision = { reviewedById: administratorId, reviewedAt: new Date() };

    if (approvedCopy !== null && approvalStatus === 'REJECTED') {
      // Only copyOf (via updateOwnActivity) writes this column, so it always has this shape.
      const { schedules, costItems, ...fields } = approvedCopy as unknown as ActivityData;
      return tx.activity.update({
        where: { id },
        data: {
          ...fields,
          ...decision,
          approvalStatus: 'APPROVED',
          reviewNote: null,
          approvedCopy: Prisma.DbNull,
          schedules: { deleteMany: {}, create: schedules },
          costItems: { deleteMany: {}, create: costItems },
        },
        include: activityInclude,
      });
    }

    return tx.activity.update({
      where: { id },
      data: {
        ...decision,
        approvalStatus,
        reviewNote,
        // undefined leaves the copy as it is (NEEDS_CHANGES, or there is none).
        approvedCopy: approvalStatus === 'APPROVED' ? Prisma.DbNull : undefined,
      },
      include: activityInclude,
    });
  });
}

/**
 * Locks the activity's row until the transaction ends (SELECT ... FOR UPDATE) and returns whether it
 * exists. A second edit or review of the same activity waits here, so two requests at the same time
 * can never both make or both restore the copy of the approved version.
 */
async function lockActivity(tx: Prisma.TransactionClient, id: number): Promise<boolean> {
  const rows = await tx.$queryRaw<unknown[]>`SELECT id FROM activities WHERE id = ${id} FOR UPDATE`;
  return rows.length === 1;
}

/**
 * The content a club fills in and an administrator reviews, without ids, status or dates, in the
 * shape of ActivityData: the same shape a club sends, so it can be written back as-is.
 */
function copyOf(activity: ActivityWithRelations) {
  const { name, description, sportId, minAge, maxAge, locationType, location } = activity;
  return {
    name,
    description,
    sportId,
    minAge,
    maxAge,
    locationType,
    location,
    schedules: activity.schedules.map(({ dayOfWeek, startTime, endTime }) => ({
      dayOfWeek,
      startTime,
      endTime,
    })),
    // toFixed(2) gives an exact string such as "20.00": JSON would turn a number into a float.
    costItems: activity.costItems.map(({ type, amount, frequency }) => ({
      type,
      amount: amount.toFixed(2),
      frequency,
    })),
  } satisfies ActivityData;
}
