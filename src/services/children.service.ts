import { AppError } from '../errors/AppError';
import * as childrenRepository from '../repositories/children.repository';
import type { ChildResponse } from '../types/children.types';
import type { ChildInput } from '../validators/children.validator';

// The parent comes from the token (see requireParent), never from the request, so nobody can see or
// change another family's children. Every query also filters on the parent.

export async function createChild(input: ChildInput, parentId: number): Promise<ChildResponse> {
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
  const child = await childrenRepository.updateOwnChild(parentId, id, input);
  if (!child) throw childNotFound();
  return toChildResponse(child);
}

export async function deleteChild(parentId: number, id: number): Promise<void> {
  if (!(await childrenRepository.deleteOwnChild(parentId, id))) throw childNotFound();
}

// Also used for a child of another parent: "it exists, but it is not yours" would reveal that the
// child exists.
function childNotFound() {
  return new AppError(404, 'Child not found');
}

function toChildResponse(child: { id: number; name: string | null; birthYear: number }) {
  return { id: child.id, name: child.name, birthYear: child.birthYear };
}
