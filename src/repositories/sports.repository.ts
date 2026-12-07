import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { Sport } from '../generated/prisma/client';

export function findAllSports() {
  return prisma.sport.findMany({ orderBy: { name: 'asc' } });
}

export function findSportById(id: number) {
  return prisma.sport.findUnique({ where: { id } });
}

/** The ids from the list that exist, to check a child's favourite sports in one query. */
export async function findExistingSportIds(ids: number[]): Promise<number[]> {
  const sports = await prisma.sport.findMany({ where: { id: { in: ids } }, select: { id: true } });
  return sports.map((sport) => sport.id);
}

// The unique index on `name` decides whether a name is taken, so this also holds when two requests
// with the same name arrive at the same time. The service turns the results into 404 and 409.

export async function createSport(name: string): Promise<Sport | 'name-taken'> {
  try {
    return await prisma.sport.create({ data: { name } });
  } catch (err) {
    if (hasCode(err, 'P2002')) return 'name-taken';
    throw err;
  }
}

export async function updateSport(
  id: number,
  name: string,
): Promise<Sport | 'name-taken' | 'not-found'> {
  try {
    return await prisma.sport.update({ where: { id }, data: { name } });
  } catch (err) {
    if (hasCode(err, 'P2002')) return 'name-taken';
    if (hasCode(err, 'P2025')) return 'not-found';
    throw err;
  }
}

/**
 * Deletes a sport; children lose it from their favourites (cascade). A sport that activities still
 * use is refused by the foreign key (Restrict), so no activity is left without a sport.
 * The foreign key can't see inside an activity's `approvedCopy` (JSON), so that is checked first:
 * otherwise rejecting a change would restore a sport that is gone. FOR SHARE waits for an edit that
 * is being saved at the same moment, so a copy made by that edit is seen too.
 */
export async function deleteSport(id: number): Promise<'deleted' | 'not-found' | 'in-use'> {
  try {
    return await prisma.$transaction(async (tx) => {
      const copies = await tx.$queryRaw<unknown[]>`
        SELECT id FROM activities
        WHERE JSON_EXTRACT(approvedCopy, '$.sportId') = ${id}
        LIMIT 1 FOR SHARE`;
      if (copies.length > 0) return 'in-use';

      const { count } = await tx.sport.deleteMany({ where: { id } });
      return count === 1 ? 'deleted' : 'not-found';
    });
  } catch (err) {
    if (hasCode(err, 'P2003')) return 'in-use';
    throw err;
  }
}

// P2002 = unique constraint failed, P2025 = record to update not found, P2003 = a foreign key
// (here: activities using the sport) refused the delete.
function hasCode(err: unknown, code: string) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === code;
}
