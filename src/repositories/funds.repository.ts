import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { Fund } from '../generated/prisma/client';
import type { FundData } from '../types/funds.types';

export function findAllFunds() {
  return prisma.fund.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }] });
}

export function findFundById(id: number) {
  return prisma.fund.findUnique({ where: { id } });
}

// The unique index on `name` decides whether a name is taken, so this also holds when two requests
// with the same name arrive at the same time. The service turns 'name-taken' into a 409.

export async function createFund(data: FundData): Promise<Fund | 'name-taken'> {
  try {
    return await prisma.fund.create({ data });
  } catch (err) {
    if (isUniqueViolation(err)) return 'name-taken';
    throw err;
  }
}

export async function updateFund(
  id: number,
  data: FundData,
): Promise<Fund | 'name-taken' | 'not-found'> {
  try {
    return await prisma.fund.update({ where: { id }, data });
  } catch (err) {
    if (isUniqueViolation(err)) return 'name-taken';
    if (isRecordNotFound(err)) return 'not-found';
    throw err;
  }
}

/** Returns false when the fund doesn't exist. */
export async function deleteFund(id: number): Promise<boolean> {
  const { count } = await prisma.fund.deleteMany({ where: { id } });
  return count === 1;
}

// P2002 is Prisma's error code for "unique constraint failed"; `name` is the only unique field.
function isUniqueViolation(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

// P2025 is Prisma's error code for "the record to update was not found".
function isRecordNotFound(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';
}
