import type { NextFunction, Request } from 'express';

import { AppError } from '../errors/AppError';
import * as authService from '../services/auth.service';
import type { Authenticated } from '../types/auth.types';
import { readBearerToken } from './readBearerToken';

/**
 * For routes every logged-in account may use, whatever its role (GET /api/auth/me, changing the
 * password, the details of an activity). Stores the role and id on `req.account`. The account is
 * checked in the database, so a deleted or blocked account's token stops working at once.
 * Unlike requireClubRepresentative it lets a representative with a temporary password through,
 * because changing that password is exactly what they have to do.
 */
export async function requireAccount(req: Request, _res: unknown, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) {
    throw new AppError(401, 'Log in to do this');
  }
  req.account = await loadAccount(token);
  next();
}

/**
 * For public routes that show more to a logged-in account (GET /api/activities). Without a token
 * the request goes on as a visitor; a token that is sent must be valid, so a broken or expired
 * login is reported (401) instead of silently showing the visitor's preview.
 */
export async function optionalAccount(req: Request, _res: unknown, next: NextFunction) {
  const token = readBearerToken(req);
  if (token) {
    req.account = await loadAccount(token);
  }
  next();
}

async function loadAccount(token: string): Promise<Authenticated> {
  const account = authService.verifyAnyToken(token);
  // 401 when the account no longer exists, 403 when it is blocked.
  await authService.getAccount(account);
  return account;
}

/** Use in controllers behind requireAccount to get the logged-in account. */
export function getAccount(req: Request): Authenticated {
  if (!req.account) {
    throw new AppError(401, 'Log in to do this');
  }
  return req.account;
}

/** Use in controllers behind optionalAccount: the logged-in account, or undefined for a visitor. */
export function getOptionalAccount(req: Request): Authenticated | undefined {
  return req.account;
}
