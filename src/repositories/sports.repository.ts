import { prisma } from '../db/prisma';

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
