import { AppError } from '../errors/AppError';
import type { Parent } from '../generated/prisma/client';
import * as parentsRepository from '../repositories/parents.repository';
import type { PaginatedResponse } from '../types/common.types';
import type { AdminParentResponse } from '../types/parents.types';
import type { AdminListParentsQuery } from '../validators/admin.validator';

// Parent accounts as administrators see them, so they can find and block an account. Parents sign
// up and log in through auth.service.ts.

export async function listParentsForAdmin({
  page,
  pageSize,
  email,
  blocked,
}: AdminListParentsQuery): Promise<PaginatedResponse<AdminParentResponse>> {
  const { parents, total } = await parentsRepository.findParents({
    email,
    blocked,
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return {
    data: parents.map(toAdminParentResponse),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

/**
 * Blocks or unblocks a parent. A blocked parent can't log in, their tokens stop working at once, and
 * clubs no longer see their interests. Nothing is deleted, so unblocking restores everything.
 */
export async function setParentBlocked(id: number, blocked: boolean): Promise<AdminParentResponse> {
  const parent = await parentsRepository.setParentBlocked(id, blocked);
  if (!parent) throw new AppError(404, 'Parent not found');
  return toAdminParentResponse(parent);
}

// Only the account itself: never the password hash, and not the children (an administrator doesn't
// need them to block an account).
function toAdminParentResponse(parent: Parent): AdminParentResponse {
  return {
    id: parent.id,
    email: parent.email,
    createdAt: parent.createdAt.toISOString(),
    blocked: parent.blockedAt !== null,
  };
}
