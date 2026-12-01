import type { NextFunction, Request } from 'express';

import { AppError } from '../errors/AppError';
import * as administratorsRepository from '../repositories/administrators.repository';
import * as authService from '../services/auth.service';
import type { AuthenticatedAdministrator } from '../types/auth.types';
import { readBearerToken } from './readBearerToken';

/**
 * Put this before any route that only administrators may use. It expects the header
 * `Authorization: Bearer <token>` and stores the administrator on `req.administrator`.
 */
export async function requireAdministrator(req: Request, _res: unknown, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) {
    throw new AppError(401, 'Log in as an administrator to do this');
  }

  // Read from the database, so a deleted administrator's token stops working immediately.
  const administrator = await administratorsRepository.findAdministratorById(
    authService.verifyAdministratorToken(token),
  );
  if (!administrator) {
    throw new AppError(401, 'Invalid or expired token');
  }

  req.administrator = { id: administrator.id };
  next();
}

/** Use in controllers behind requireAdministrator to get the logged-in administrator. */
export function getAdministrator(req: Request): AuthenticatedAdministrator {
  if (!req.administrator) {
    throw new AppError(401, 'Log in as an administrator to do this');
  }
  return req.administrator;
}
