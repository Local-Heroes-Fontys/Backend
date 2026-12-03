import type { NextFunction, Request } from 'express';

import { AppError } from '../errors/AppError';
import * as clubRepresentativesRepository from '../repositories/clubRepresentatives.repository';
import * as authService from '../services/auth.service';
import type { AuthenticatedRepresentative } from '../types/auth.types';
import { readBearerToken } from './readBearerToken';
import { ACCOUNT_BLOCKED } from '../services/auth.service';

/**
 * Put this before any route that only club representatives may use. It expects the header
 * `Authorization: Bearer <token>` and stores the representative on `req.clubRepresentative`.
 */
export async function requireClubRepresentative(req: Request, _res: unknown, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) {
    throw new AppError(401, 'Log in as a club representative to do this');
  }

  const representative = await clubRepresentativesRepository.findRepresentativeById(
    authService.verifyRepresentativeToken(token),
  );
  if (!representative) {
    throw new AppError(401, 'Invalid or expired token');
  }
  // Checked on every request, so blocking the club takes effect at once, also for earlier tokens.
  if (representative.club.blockedAt) {
    throw new AppError(403, ACCOUNT_BLOCKED);
  }
  // An account made by an administrator starts with a temporary password that the administrator
  // knows. Nothing else is allowed until the representative chose their own (PUT /api/auth/password).
  if (representative.mustChangePassword) {
    throw new AppError(403, 'Change your temporary password first');
  }

  req.clubRepresentative = { id: representative.id, clubId: representative.clubId };
  next();
}

/** Use in controllers behind requireClubRepresentative to get the logged-in representative. */
export function getClubRepresentative(req: Request): AuthenticatedRepresentative {
  if (!req.clubRepresentative) {
    throw new AppError(401, 'Log in as a club representative to do this');
  }
  return req.clubRepresentative;
}
