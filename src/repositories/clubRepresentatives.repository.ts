import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { NewRepresentativeData } from '../types/clubs.types';
import { registerEmail } from './accounts.repository';

// These records contain the password hash, so they must never be sent to the client as-is.

// With the club's blockedAt, because a blocked club's representatives can't log in.
const withClubBlocked = {
  club: { select: { blockedAt: true } },
} satisfies Prisma.ClubRepresentativeInclude;

export function findRepresentativeById(id: number) {
  return prisma.clubRepresentative.findUnique({ where: { id }, include: withClubBlocked });
}

/**
 * Adds a representative to an existing club. Returns null when the email is taken, by an account of
 * any role: the unique keys decide, so this also holds for two requests at the same moment.
 */
export async function createRepresentative(clubId: number, data: NewRepresentativeData) {
  try {
    return await prisma.clubRepresentative.create({
      data: { ...data, clubId, accountEmail: registerEmail(data.email) },
    });
  } catch (err) {
    // P2002 is Prisma's error code for "unique constraint failed"; the email is the only unique
    // value written here.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
    throw err;
  }
}

/** The representative chose their own password, so it is no longer a temporary one. */
export async function updatePasswordHash(id: number, passwordHash: string): Promise<void> {
  await prisma.clubRepresentative.update({
    where: { id },
    data: { passwordHash, mustChangePassword: false },
  });
}
