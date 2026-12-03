import { AppError } from '../errors/AppError';
import * as childrenRepository from '../repositories/children.repository';
import type { ChildWithFavourites } from '../repositories/children.repository';
import * as sportsRepository from '../repositories/sports.repository';
import type { ChildResponse } from '../types/children.types';
import type { ChildInput } from '../validators/children.validator';

// The parent comes from the token (see requireParent), never from the request, so nobody can see or
// change another family's children. Every query also filters on the parent.

export async function createChild(input: ChildInput, parentId: number): Promise<ChildResponse> {
  await assertSportsExist(input.favouriteSportIds);
  const child = await childrenRepository.createChild(parentId, input);
  return toChildResponse(child);
}

export async function listChildren(parentId: number): Promise<ChildResponse[]> {
  const children = await childrenRepository.findChildren(parentId);
  return children.map(toChildResponse);
}

export async function getChild(parentId: number, id: number): Promise<ChildResponse> {
  const child = await childrenRepository.findOwnChild(parentId, id);
  if (!child) throw childNotFound();
  return toChildResponse(child);
}

export async function updateChild(
  parentId: number,
  id: number,
  input: ChildInput,
): Promise<ChildResponse> {
  await assertSportsExist(input.favouriteSportIds);
  const child = await childrenRepository.updateOwnChild(parentId, id, input);
  if (!child) throw childNotFound();
  return toChildResponse(child);
}

export async function deleteChild(parentId: number, id: number): Promise<void> {
  if (!(await childrenRepository.deleteOwnChild(parentId, id))) throw childNotFound();
}

/**
 * The child's age today. We don't know the day, so the birthday counts from the first day of the
 * birth month. Without a month (children added before it was asked) only the year is used.
 */
export function childAge(
  { birthYear, birthMonth }: { birthYear: number; birthMonth: number | null },
  today = new Date(),
): number {
  const years = today.getFullYear() - birthYear;
  const hadBirthdayThisYear = birthMonth === null || today.getMonth() + 1 >= birthMonth;
  return Math.max(0, hadBirthdayThisYear ? years : years - 1);
}

// Also used for a child of another parent: "it exists, but it is not yours" would reveal that the
// child exists.
function childNotFound() {
  return new AppError(404, 'Child not found');
}

// Like an activity's sport: only existing sports, never a new one.
async function assertSportsExist(ids: number[]) {
  if (ids.length === 0) return;
  const existing = await sportsRepository.findExistingSportIds(ids);
  const missing = ids.filter((id) => !existing.includes(id));
  if (missing.length > 0) {
    throw new AppError(400, `Sport ${missing.join(', ')} does not exist`);
  }
}

export function toChildResponse(child: ChildWithFavourites): ChildResponse {
  return {
    id: child.id,
    name: child.name,
    birthYear: child.birthYear,
    birthMonth: child.birthMonth,
    age: childAge(child),
    favouriteSports: child.favouriteSports.map(({ sport }) => ({ id: sport.id, name: sport.name })),
  };
}
