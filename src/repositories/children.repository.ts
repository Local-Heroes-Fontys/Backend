import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import type { ChildData } from '../types/children.types';

// Every query below also filters on the parent, so a child of another parent is never found,
// changed or deleted through the wrong parent's URL.

// Every query returns the child with its favourite sports, so the service builds one response.
export const childInclude = {
  favouriteSports: { include: { sport: true }, orderBy: { sport: { name: 'asc' } } },
} satisfies Prisma.ChildInclude;

export type ChildWithFavourites = Prisma.ChildGetPayload<{ include: typeof childInclude }>;

export function createChild(parentId: number, { favouriteSportIds, ...fields }: ChildData) {
  return prisma.child.create({
    data: {
      ...fields,
      parentId,
      favouriteSports: { create: favouriteSportIds.map((sportId) => ({ sportId })) },
    },
    include: childInclude,
  });
}

export function findChildren(parentId: number) {
  return prisma.child.findMany({
    where: { parentId },
    include: childInclude,
    orderBy: { id: 'asc' },
  });
}

export function findOwnChild(parentId: number, id: number) {
  return prisma.child.findFirst({ where: { id, parentId }, include: childInclude });
}

/**
 * Replaces the child's details and favourite sports in one transaction. Returns null when this
 * parent has no child with this id.
 */
export async function updateOwnChild(
  parentId: number,
  id: number,
  { favouriteSportIds, ...fields }: ChildData,
) {
  try {
    return await prisma.child.update({
      where: { id, parentId },
      data: {
        ...fields,
        favouriteSports: {
          deleteMany: {},
          create: favouriteSportIds.map((sportId) => ({ sportId })),
        },
      },
      include: childInclude,
    });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/** Returns false when this parent has no child with this id. */
export async function deleteOwnChild(parentId: number, id: number): Promise<boolean> {
  const { count } = await prisma.child.deleteMany({ where: { id, parentId } });
  return count === 1;
}

// P2025 is Prisma's error code for "record to update not found".
function isNotFound(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025';
}
