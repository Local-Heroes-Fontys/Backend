import { AppError } from '../errors/AppError';
import type { Parent } from '../generated/prisma/client';
import * as parentsRepository from '../repositories/parents.repository';
import type { PaginatedResponse } from '../types/common.types';
import type { AdminParentResponse, ParentProfileResponse } from '../types/parents.types';
import type { AuthenticatedParent } from '../types/auth.types';
import type { ParentProfileInput } from '../validators/auth.validator';
import type { AdminListParentsQuery } from '../validators/admin.validator';

// A parent's own profile (contact details for clubs), and parent accounts as administrators see
// them, so they can find and block an account. Parents sign up and log in through auth.service.ts.

/** The logged-in parent's contact details. The parent comes from the token (requireParent). */
export async function getOwnProfile(parent: AuthenticatedParent): Promise<ParentProfileResponse> {
  const found = await parentsRepository.findParentById(parent.id);
  // requireParent just loaded this parent, so this only happens if it was deleted in between.
  if (!found) throw new AppError(401, 'Invalid or expired token');
  return toProfileResponse(found);
}

/** Replaces the contact details: a field that is left out is cleared (not shared). */
export async function updateOwnProfile(
  input: ParentProfileInput,
  parent: AuthenticatedParent,
): Promise<ParentProfileResponse> {
  return toProfileResponse(await parentsRepository.updateProfile(parent.id, input));
}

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

function toProfileResponse(parent: Parent): ParentProfileResponse {
  return { id: parent.id, email: parent.email, name: parent.name, phone: parent.phone };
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
