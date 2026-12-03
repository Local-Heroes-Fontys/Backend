import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { ApprovalStatus } from '../generated/prisma/enums';
import type { ClubData, NewRepresentativeData } from '../types/clubs.types';
import { registerEmail } from './accounts.repository';

interface ClubFilters {
  /** Leave out to get clubs with any status (only for administrators). */
  approvalStatus?: ApprovalStatus;
  /** True for the public list: leaves out blocked clubs. */
  onlyNotBlocked?: boolean;
  skip: number;
  take: number;
}

export async function findClubs({ approvalStatus, onlyNotBlocked, skip, take }: ClubFilters) {
  // Prisma ignores `undefined` values, so no status means "every status".
  const where: Prisma.SportsClubWhereInput = {
    approvalStatus,
    blockedAt: onlyNotBlocked ? null : undefined,
  };
  // $transaction with an array runs both queries on the same snapshot, so `total` matches the page.
  const [clubs, total] = await prisma.$transaction([
    prisma.sportsClub.findMany({ where, orderBy: { id: 'asc' }, skip, take }),
    prisma.sportsClub.count({ where }),
  ]);
  return { clubs, total };
}

export function findClubById(id: number) {
  return prisma.sportsClub.findUnique({ where: { id } });
}

export function findClubByIdOrThrow(id: number) {
  return prisma.sportsClub.findUniqueOrThrow({ where: { id } });
}

// A nested write: the club and its first representative are saved in one transaction, so there is
// never a club without a representative to manage it. The administrator who creates the club has
// checked it, so it is APPROVED at once and the administrator is recorded as the reviewer.
export function createClubWithRepresentative(
  club: ClubData,
  representative: NewRepresentativeData,
  administratorId: number,
) {
  return prisma.clubRepresentative.create({
    data: {
      ...representative,
      accountEmail: registerEmail(representative.email),
      club: {
        create: {
          ...club,
          approvalStatus: 'APPROVED',
          reviewedById: administratorId,
          reviewedAt: new Date(),
        },
      },
    },
    include: { club: true },
  });
}

// Only the details from ClubData are written, so a club can't change its approval status or unblock
// itself. Club details don't need review: the change is visible at once (only activity changes are
// reviewed, see activities.repository.ts).
export function updateClub(id: number, data: ClubData) {
  return prisma.sportsClub.update({ where: { id }, data });
}

/**
 * Blocks or unblocks a club. Blocking an already blocked club keeps the first `blockedAt`.
 * Returns null when the club doesn't exist.
 */
export async function setClubBlocked(id: number, blocked: boolean) {
  // Only rows that change are written, so a second "block" doesn't move the date.
  await prisma.sportsClub.updateMany({
    where: { id, blockedAt: blocked ? null : { not: null } },
    data: { blockedAt: blocked ? new Date() : null },
  });
  return prisma.sportsClub.findUnique({ where: { id } });
}

/** Records an administrator's decision. Returns null when the club doesn't exist. */
export async function reviewClub(
  id: number,
  approvalStatus: Extract<ApprovalStatus, 'APPROVED' | 'REJECTED'>,
  administratorId: number,
) {
  try {
    return await prisma.sportsClub.update({
      where: { id },
      data: { approvalStatus, reviewedById: administratorId, reviewedAt: new Date() },
    });
  } catch (err) {
    // P2025 is Prisma's error code for "the record to update was not found".
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') return null;
    throw err;
  }
}
