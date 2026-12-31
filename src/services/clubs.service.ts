import { AppError } from '../errors/AppError';
import { Prisma } from '../generated/prisma/client';
import type { SportsClub } from '../generated/prisma/client';
import * as accountsRepository from '../repositories/accounts.repository';
import * as clubRepresentativesRepository from '../repositories/clubRepresentatives.repository';
import * as clubsRepository from '../repositories/clubs.repository';
import type { AuthenticatedAdministrator, AuthenticatedRepresentative } from '../types/auth.types';
import type {
  ClubResponse,
  CreateClubResponse,
  PublicClubResponse,
  NewRepresentativeData,
  RepresentativeResponse,
} from '../types/clubs.types';
import type { PaginatedResponse } from '../types/common.types';
import type { AdminListClubsQuery, ReviewInput } from '../validators/admin.validator';
import type {
  ClubInput,
  CreateClubInput,
  ListClubsQuery,
  NewRepresentativeInput,
} from '../validators/clubs.validator';
import { EMAIL_TAKEN } from './auth.service';
import * as passwordService from './password.service';

/**
 * For administrators: creates a club (APPROVED) with its first representative. There is no public
 * sign-up for clubs. The representative gets a temporary password and must change it first.
 */
export async function createClub(
  { club, representative }: CreateClubInput,
  administrator: AuthenticatedAdministrator,
): Promise<CreateClubResponse> {
  // One email, one account: also refused when a parent or an administrator has this email.
  if (await accountsRepository.isEmailInUse(representative.email)) {
    throw new AppError(409, EMAIL_TAKEN);
  }

  try {
    const created = await clubsRepository.createClubWithRepresentative(
      club,
      await toNewRepresentativeData(representative),
      administrator.id,
    );
    return {
      club: toClubResponse(created.club),
      representative: toRepresentativeResponse(created),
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

/** For administrators: one more representative for an existing club, e.g. a new board member. */
export async function addRepresentative(
  clubId: number,
  input: NewRepresentativeInput,
): Promise<RepresentativeResponse> {
  if (!(await clubsRepository.findClubById(clubId))) {
    throw new AppError(404, 'Club not found');
  }
  if (await accountsRepository.isEmailInUse(input.email)) {
    throw new AppError(409, EMAIL_TAKEN);
  }
  const representative = await clubRepresentativesRepository.createRepresentative(
    clubId,
    await toNewRepresentativeData(input),
  );
  if (!representative) throw new AppError(409, EMAIL_TAKEN);
  return toRepresentativeResponse(representative);
}

/** The public list: only APPROVED clubs. */
export function listClubs(query: ListClubsQuery): Promise<PaginatedResponse<PublicClubResponse>> {
  return findClubsPage({ ...query, approvalStatus: 'APPROVED' }, true, toPublicClubResponse);
}

/** The public details. A club that is not approved or is blocked is a 404, as if it doesn't exist. */
export async function getClub(id: number): Promise<PublicClubResponse> {
  const club = await clubsRepository.findClubById(id);
  if (!club || club.approvalStatus !== 'APPROVED' || club.blockedAt) {
    throw new AppError(404, 'Club not found');
  }
  return toPublicClubResponse(club);
}

/** For administrators: clubs with any status, or only the given one (e.g. the PENDING queue). */
export function listClubsForAdmin(
  query: AdminListClubsQuery,
): Promise<PaginatedResponse<ClubResponse>> {
  return findClubsPage(query, false, toClubResponse);
}

/**
 * For administrators: blocks or unblocks a whole club. While blocked, its representatives can't log
 * in and the club and its activities are hidden from the website. Nothing is deleted.
 */
export async function setClubBlocked(id: number, blocked: boolean): Promise<ClubResponse> {
  const club = await clubsRepository.setClubBlocked(id, blocked);
  if (!club) {
    throw new AppError(404, 'Club not found');
  }
  return toClubResponse(club);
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

/** For a representative: their own club, whatever its status (the public endpoints hide it). */
export async function getOwnClub(
  representative: AuthenticatedRepresentative,
): Promise<ClubResponse> {
  // The representative's club is read from the database on every request (see
  // requireClubRepresentative), and a club with representatives can't be deleted, so it exists.
  return toClubResponse(await clubsRepository.findClubByIdOrThrow(representative.clubId));
}

/**
 * Replaces the details of the representative's own club. The club comes from the token, so another
 * club can't even be addressed. No review is needed: the new details are visible at once.
 */
export async function updateOwnClub(
  input: ClubInput,
  representative: AuthenticatedRepresentative,
): Promise<ClubResponse> {
  return toClubResponse(await clubsRepository.updateClub(representative.clubId, input));
}

/** One page of clubs; `toResponse` decides how much of each club is sent (public or not). */
async function findClubsPage<T>(
  { page, pageSize, approvalStatus }: AdminListClubsQuery,
  onlyNotBlocked: boolean,
  toResponse: (club: SportsClub) => T,
): Promise<PaginatedResponse<T>> {
  const { clubs, total } = await clubsRepository.findClubs({
    approvalStatus,
    onlyNotBlocked,
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return {
    data: clubs.map(toResponse),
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
    blocked: club.blockedAt !== null,
  };
}

async function toNewRepresentativeData(
  input: NewRepresentativeInput,
): Promise<NewRepresentativeData> {
  return {
    name: input.name,
    email: input.email,
    passwordHash: await passwordService.hashPassword(input.temporaryPassword),
    mustChangePassword: true,
  };
}

// Built by hand, so the password hash never leaves the server.
function toRepresentativeResponse(rep: {
  id: number;
  name: string;
  email: string;
  mustChangePassword: boolean;
}): RepresentativeResponse {
  return {
    id: rep.id,
    name: rep.name,
    email: rep.email,
    mustChangePassword: rep.mustChangePassword,
  };
}

/**
 * The public view of a club: no contact details (see `PublicClubResponse`). The fields are listed
 * one by one, so a field added to the club later is not public until someone adds it here.
 */
function toPublicClubResponse(club: SportsClub): PublicClubResponse {
  return {
    id: club.id,
    name: club.name,
    description: club.description,
    address: club.address,
    approvalStatus: club.approvalStatus,
    blocked: club.blockedAt !== null,
  };
}
