import { AppError } from '../errors/AppError';
import { Prisma } from '../generated/prisma/client';
import type { SportsClub } from '../generated/prisma/client';
import * as clubRepresentativesRepository from '../repositories/clubRepresentatives.repository';
import * as clubsRepository from '../repositories/clubs.repository';
import type { AuthenticatedAdministrator, AuthenticatedRepresentative } from '../types/auth.types';
import type { ClubResponse, RegisterClubResponse } from '../types/clubs.types';
import type { PaginatedResponse } from '../types/common.types';
import type { AdminListClubsQuery, ReviewInput } from '../validators/admin.validator';
import type { ClubInput, ListClubsQuery, RegisterClubInput } from '../validators/clubs.validator';
import * as passwordService from './password.service';

const EMAIL_TAKEN = 'A club representative with this email already exists';

/** Saves a new club (status PENDING) together with its first representative. */
export async function registerClub(input: RegisterClubInput): Promise<RegisterClubResponse> {
  const { club, representative } = input;
  if (await clubRepresentativesRepository.findRepresentativeByEmail(representative.email)) {
    throw new AppError(409, EMAIL_TAKEN);
  }

  try {
    const created = await clubsRepository.createClubWithRepresentative(club, {
      name: representative.name,
      email: representative.email,
      passwordHash: await passwordService.hashPassword(representative.password),
    });
    return {
      club: toClubResponse(created.club),
      // Built by hand, so the password hash never leaves the server.
      representative: { id: created.id, name: created.name, email: created.email },
    };
  } catch (err) {
    // Two requests with the same email at the same time both pass the check above; the unique
    // index then refuses the second one.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(409, EMAIL_TAKEN);
    }
    throw err;
  }
}

/** The public list: only APPROVED clubs. */
export function listClubs(query: ListClubsQuery): Promise<PaginatedResponse<ClubResponse>> {
  return findClubsPage({ ...query, approvalStatus: 'APPROVED' });
}

/** The public details. A club that is not approved (yet) is a 404, as if it doesn't exist. */
export async function getClub(id: number): Promise<ClubResponse> {
  const club = await clubsRepository.findClubById(id);
  if (!club || club.approvalStatus !== 'APPROVED') {
    throw new AppError(404, 'Club not found');
  }
  return toClubResponse(club);
}

/** For administrators: clubs with any status, or only the given one (e.g. the PENDING queue). */
export function listClubsForAdmin(
  query: AdminListClubsQuery,
): Promise<PaginatedResponse<ClubResponse>> {
  return findClubsPage(query);
}

/** For administrators: any club, whatever its status. */
export async function getClubForAdmin(id: number): Promise<ClubResponse> {
  const club = await clubsRepository.findClubById(id);
  if (!club) {
    throw new AppError(404, 'Club not found');
  }
  return toClubResponse(club);
}

/** Approves or rejects a club. An administrator may also change an earlier decision. */
export async function reviewClub(
  id: number,
  { approvalStatus }: ReviewInput,
  administrator: AuthenticatedAdministrator,
): Promise<ClubResponse> {
  const club = await clubsRepository.reviewClub(id, approvalStatus, administrator.id);
  if (!club) {
    throw new AppError(404, 'Club not found');
  }
  return toClubResponse(club);
}

/**
 * Replaces the club details. Only a representative of the club itself may do this. The club goes
 * back to PENDING: an administrator has to review the new details.
 */
export async function updateClub(
  id: number,
  input: ClubInput,
  representative: AuthenticatedRepresentative,
): Promise<ClubResponse> {
  // The representative's club is read from the database on every request (see
  // requireClubRepresentative), so this comparison is enough.
  if (id !== representative.clubId) {
    throw (await clubsRepository.findClubById(id))
      ? new AppError(403, 'You can only change your own club')
      : new AppError(404, 'Club not found');
  }
  return toClubResponse(await clubsRepository.updateClub(id, input));
}

async function findClubsPage({
  page,
  pageSize,
  approvalStatus,
}: AdminListClubsQuery): Promise<PaginatedResponse<ClubResponse>> {
  const { clubs, total } = await clubsRepository.findClubs({
    approvalStatus,
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return {
    data: clubs.map(toClubResponse),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

/** Turns the database record into the API response (DTO). */
function toClubResponse(club: SportsClub): ClubResponse {
  return {
    id: club.id,
    name: club.name,
    description: club.description,
    address: club.address,
    contactName: club.contactName,
    contactPhone: club.contactPhone,
    contactEmail: club.contactEmail,
    approvalStatus: club.approvalStatus,
  };
}
