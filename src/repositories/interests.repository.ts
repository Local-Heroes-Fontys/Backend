import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { InterestStatus } from '../generated/prisma/enums';
import { activityInclude, newestVersionOnly, visibleToParentsWhere } from './activities.repository';
import { childInclude } from './children.repository';

// What the parent sees: the full activity, so the service can build the same activity response as
// GET /activities.
const parentInterestInclude = {
  activity: { include: activityInclude },
  child: { include: childInclude },
} satisfies Prisma.InterestInclude;

// What the club sees: only what it needs to get in touch. `select` keeps the password hash and the
// parent's other data out of the query result altogether.
const clubInterestInclude = {
  // The name of the newest version: the club's own latest text, also while it waits for a review.
  activity: { select: { id: true, versions: { ...newestVersionOnly, select: { name: true } } } },
  parent: { select: { email: true, name: true, phone: true } },
  // The month is read to work out the age; only the age leaves the server, not the month. The
  // favourite sports are not read at all: they are personal and the club doesn't need them.
  child: { select: { name: true, birthYear: true, birthMonth: true } },
} satisfies Prisma.InterestInclude;

export type ParentInterestRecord = Prisma.InterestGetPayload<{
  include: typeof parentInterestInclude;
}>;
export type ClubInterestRecord = Prisma.InterestGetPayload<{ include: typeof clubInterestInclude }>;

// ---------------------------------------------------------------------------
// Parent
// ---------------------------------------------------------------------------

/** Whether this parent already showed interest in this activity, for this child (or for none). */
export async function interestExists(
  parentId: number,
  activityId: number,
  childId: number | null,
): Promise<boolean> {
  const found = await prisma.interest.findFirst({
    where: { parentId, activityId, childId },
    select: { id: true },
  });
  return found !== null;
}

/**
 * Returns null when this interest already exists. With a child, the unique index decides, so this
 * also holds when two requests arrive at the same time. Without a child (NULL), MySQL's unique
 * index allows duplicates, so the service calls interestExists() first.
 */
export async function createInterest(parentId: number, activityId: number, childId: number | null) {
  try {
    return await prisma.interest.create({
      data: { parentId, activityId, childId },
      include: parentInterestInclude,
    });
  } catch (err) {
    if (isUniqueViolation(err)) return null;
    throw err;
  }
}

// Newest first. The id breaks ties, so the order is the same every time. Only activities parents may
// see: one that is being reviewed again is left out until it is approved, so unreviewed changes
// never reach parents. The club still sees the interest.
export function findParentInterests(parentId: number) {
  return prisma.interest.findMany({
    where: { parentId, activity: visibleToParentsWhere },
    include: parentInterestInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

/** Returns false when this parent has no interest with this id. */
export async function deleteOwnInterest(parentId: number, id: number): Promise<boolean> {
  const { count } = await prisma.interest.deleteMany({ where: { id, parentId } });
  return count === 1;
}

// ---------------------------------------------------------------------------
// Club
// ---------------------------------------------------------------------------

interface ClubInterestFilters {
  clubId: number;
  status?: InterestStatus;
  activityId?: number;
  skip: number;
  take: number;
}

/** Interests in the club's own activities. Prisma skips filters that are `undefined`. */
export async function findClubInterests({
  clubId,
  status,
  activityId,
  skip,
  take,
}: ClubInterestFilters) {
  // A blocked parent's interests are hidden from the club until the parent is unblocked.
  const where: Prisma.InterestWhereInput = {
    status,
    activityId,
    activity: { clubId },
    parent: { blockedAt: null },
  };

  // $transaction with an array runs both queries on the same snapshot, so `total` matches the page.
  const [interests, total] = await prisma.$transaction([
    prisma.interest.findMany({
      where,
      include: clubInterestInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    }),
    prisma.interest.count({ where }),
  ]);
  return { interests, total };
}

/**
 * Only changes the interest when it is about an activity of this club: the ownership check and the
 * write are one operation. Returns null when nothing matched.
 */
export async function updateClubInterestStatus(
  id: number,
  clubId: number,
  status: InterestStatus,
): Promise<ClubInterestRecord | null> {
  const { count } = await prisma.interest.updateMany({
    where: { id, activity: { clubId }, parent: { blockedAt: null } },
    data: { status },
  });
  if (count === 0) return null;
  return prisma.interest.findUnique({ where: { id }, include: clubInterestInclude });
}

// P2002 is Prisma's error code for "unique constraint failed", here (parent, activity, child).
function isUniqueViolation(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}
