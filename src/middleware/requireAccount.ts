import type { NextFunction, Request } from 'express';

import { AppError } from '../errors/AppError';
import * as authService from '../services/auth.service';
import type { Authenticated } from '../types/auth.types';
import { readBearerToken } from './readBearerToken';

/**
 * For routes every logged-in account may use, whatever its role (GET /api/auth/me, changing the
 * password). Stores the role and id on `req.account`; the service checks that the account exists.
 * Unlike requireClubRepresentative it lets a representative with a temporary password through,
 * because changing that password is exactly what they have to do.
 */
export function requireAccount(req: Request, _res: unknown, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) {
    throw new AppError(401, 'Log in to do this');
  }
  req.account = authService.verifyAnyToken(token);
  next();
}

/** Use in controllers behind requireAccount to get the logged-in account. */
export function getAccount(req: Request): Authenticated {
  if (!req.account) {
    throw new AppError(401, 'Log in to do this');
  }
  return req.account;
}
