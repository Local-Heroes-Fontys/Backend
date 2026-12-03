import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { CreateParentData, ParentProfileData } from '../types/parents.types';

export function findParentByEmail(email: string) {
  return prisma.parent.findUnique({ where: { email } });
}

export function findParentById(id: number) {
  return prisma.parent.findUnique({ where: { id } });
}

// Returns null when the email is already taken. The unique index decides, so this also holds when
// two requests with the same email arrive at the same time.
export async function createParent(data: CreateParentData) {
  try {
    return await prisma.parent.create({ data });
  } catch (err) {
    if (isDuplicateEmail(err)) return null;
    throw err;
  }
}

// P2002 is Prisma's error code for "unique constraint failed". Email is the only unique field
// that is written here.
function isDuplicateEmail(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export function updateProfile(id: number, data: ParentProfileData) {
  return prisma.parent.update({ where: { id }, data });
}

export async function updatePasswordHash(id: number, passwordHash: string): Promise<void> {
  await prisma.parent.update({ where: { id }, data: { passwordHash } });
}

interface ParentFilters {
  /** Part of the email address, e.g. "@example.com". */
  email?: string;
  blocked?: boolean;
  skip: number;
  take: number;
}

/** For administrators. Prisma skips filters that are `undefined`. */
export async function findParents({ email, blocked, skip, take }: ParentFilters) {
  const where: Prisma.ParentWhereInput = {
    email: email ? { contains: email } : undefined,
    blockedAt: blocked === undefined ? undefined : blocked ? { not: null } : null,
  };
  const [parents, total] = await prisma.$transaction([
    prisma.parent.findMany({ where, orderBy: { id: 'asc' }, skip, take }),
    prisma.parent.count({ where }),
  ]);
  return { parents, total };
}

/**
 * Blocks or unblocks a parent. Blocking an already blocked parent keeps the first `blockedAt`.
 * Returns null when the parent doesn't exist.
 */
export async function setParentBlocked(id: number, blocked: boolean) {
  // Only rows that change are written, so a second "block" doesn't move the date.
  await prisma.parent.updateMany({
    where: { id, blockedAt: blocked ? null : { not: null } },
    data: { blockedAt: blocked ? new Date() : null },
  });
  return prisma.parent.findUnique({ where: { id } });
}
