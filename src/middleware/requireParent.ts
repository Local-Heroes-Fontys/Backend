import type { NextFunction, Request } from 'express';

import { AppError } from '../errors/AppError';
import * as parentsRepository from '../repositories/parents.repository';
import * as authService from '../services/auth.service';
import type { AuthenticatedParent } from '../types/auth.types';
import { readBearerToken } from './readBearerToken';
import { ACCOUNT_BLOCKED } from '../services/auth.service';

/**
 * Put this before any route that only parents may use (everything under /api/me for parents). It
 * expects `Authorization: Bearer <token>` and stores the parent on `req.parent`. The parent always
 * comes from the token, never from the URL or body, so a parent can only reach their own data.
 */
export async function requireParent(req: Request, _res: unknown, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) {
    throw new AppError(401, 'Log in as a parent to do this');
  }

  // Read from the database, so a deleted account's token stops working immediately.
  const parent = await parentsRepository.findParentById(authService.verifyParentToken(token));
  if (!parent) {
    throw new AppError(401, 'Invalid or expired token');
  }
  // Checked on every request, so blocking takes effect at once, also for tokens issued earlier.
  if (parent.blockedAt) {
    throw new AppError(403, ACCOUNT_BLOCKED);
  }

  req.parent = { id: parent.id };
  next();
}

/** Use in controllers behind requireParent to get the logged-in parent. */
export function getParent(req: Request): AuthenticatedParent {
  if (!req.parent) {
    throw new AppError(401, 'Log in as a parent to do this');
  }
  return req.parent;
}
