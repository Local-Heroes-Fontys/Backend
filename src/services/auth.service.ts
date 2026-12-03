import jwt from 'jsonwebtoken';

import { env } from '../config/env';
import { AppError } from '../errors/AppError';

/** Every kind of account that can log in with a token. Parents will be added here later. */
export type Role = 'club_representative' | 'administrator';

// The token only says WHO the user is and in which role. Everything else (which club a
// representative belongs to, whether the account still exists) is always read from the database,
// so a change takes effect immediately and can't be faked in the token.

/** Used by the (future) login endpoints and by `npm run token:dev`. */
export function createToken(role: Role, accountId: number): string {
  return jwt.sign({ role }, env.JWT_SECRET, {
    subject: String(accountId),
    expiresIn: '8h',
    algorithm: 'HS256',
  });
}

/**
 * Returns the account id from a valid token for this role, or throws a 401. A representative's
 * token is refused where an administrator is needed, and the other way around.
 */
export function verifyToken(token: string, role: Role): number {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    if (typeof payload === 'object' && payload.role === role && payload.sub) {
      return Number(payload.sub);
    }
  } catch {
    // Expired, tampered with or signed with another secret: all handled the same way below.
  }
  throw new AppError(401, 'Invalid or expired token');
}

export function createRepresentativeToken(representativeId: number): string {
  return createToken('club_representative', representativeId);
}

export function verifyRepresentativeToken(token: string): number {
  return verifyToken(token, 'club_representative');
}

export function createAdministratorToken(administratorId: number): string {
  return createToken('administrator', administratorId);
}

export function verifyAdministratorToken(token: string): number {
  return verifyToken(token, 'administrator');
}
