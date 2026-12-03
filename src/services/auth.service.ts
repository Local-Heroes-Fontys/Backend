import jwt from 'jsonwebtoken';

import { env } from '../config/env';
import { AppError } from '../errors/AppError';
import * as accountsRepository from '../repositories/accounts.repository';
import * as administratorsRepository from '../repositories/administrators.repository';
import * as clubRepresentativesRepository from '../repositories/clubRepresentatives.repository';
import * as parentsRepository from '../repositories/parents.repository';
import type { AccountResponse, Authenticated, LoginResponse } from '../types/auth.types';
import type {
  ChangePasswordInput,
  LoginInput,
  ParentSignupInput,
} from '../validators/auth.validator';
import * as passwordService from './password.service';

/**
 * Every kind of account that can log in. Each has its own table; one login serves all of them,
 * because an email belongs to one account only (account_emails, see schema.prisma).
 */
export const ROLES = ['parent', 'club_representative', 'administrator'] as const;
export type Role = (typeof ROLES)[number];

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

// The token only says WHO the user is and in which role. Everything else (which club a
// representative belongs to, whether the account still exists) is always read from the database,
// so a change takes effect immediately and can't be faked in the token.

export function createToken(role: Role, accountId: number): string {
  return jwt.sign({ role }, env.JWT_SECRET, {
    subject: String(accountId),
    expiresIn: '8h',
    algorithm: 'HS256',
  });
}

/** The role and account id from a valid token, or a 401. */
export function verifyAnyToken(token: string): Authenticated {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    if (
      typeof payload === 'object' &&
      ROLES.includes(payload.role) &&
      payload.sub &&
      Number.isInteger(Number(payload.sub))
    ) {
      return { role: payload.role as Role, id: Number(payload.sub) };
    }
  } catch {
    // Expired, tampered with or signed with another secret: all handled the same way below.
  }
  throw new AppError(401, 'Invalid or expired token');
}

/**
 * Returns the account id from a valid token for this role, or throws a 401. A token of one role
 * is refused wherever another role is needed, so a club can never act as an administrator.
 */
export function verifyToken(token: string, role: Role): number {
  const account = verifyAnyToken(token);
  if (account.role !== role) throw new AppError(401, 'Invalid or expired token');
  return account.id;
}

export const createParentToken = (id: number) => createToken('parent', id);
export const verifyParentToken = (token: string) => verifyToken(token, 'parent');
export const createRepresentativeToken = (id: number) => createToken('club_representative', id);
export const verifyRepresentativeToken = (token: string) =>
  verifyToken(token, 'club_representative');
export const createAdministratorToken = (id: number) => createToken('administrator', id);
export const verifyAdministratorToken = (token: string) => verifyToken(token, 'administrator');

// ---------------------------------------------------------------------------
// Sign-up and login
// ---------------------------------------------------------------------------

/** An email belongs to one account only, whatever its role. */
export const EMAIL_TAKEN = 'An account with this email already exists';
/** For a blocked parent, or a representative of a blocked club. Only shown after a valid login. */
export const ACCOUNT_BLOCKED =
  'This account is blocked. Contact Local Heroes if you think this is a mistake.';
// The same message for an unknown email and a wrong password, so the login can't be used to find
// out which emails have an account.
const INVALID_LOGIN = 'Invalid email or password';

/** Only parents sign up themselves. Clubs get an account from an administrator. */
export async function signupParent(input: ParentSignupInput): Promise<LoginResponse> {
  // Also refused when a club representative or an administrator has this email.
  if (await accountsRepository.isEmailInUse(input.email)) {
    throw new AppError(409, EMAIL_TAKEN);
  }
  const parent = await parentsRepository.createParent({
    email: input.email,
    name: input.name,
    phone: input.phone,
    passwordHash: await passwordService.hashPassword(input.password),
  });
  // Still possible after the check above, when two requests use the same email at the same time.
  if (!parent) throw new AppError(409, EMAIL_TAKEN);

  return loginResponse('parent', parent.id);
}

/**
 * One login for every role: the email says which account it is, so the user doesn't choose a role.
 * The response tells the frontend the role.
 */
export async function login({ email, password }: LoginInput): Promise<LoginResponse> {
  const found = await accountsRepository.findAccountByEmail(email);
  const account = found?.account;
  // Without an account we still check the password against a dummy hash, so the answer takes as
  // long as with a wrong password and doesn't reveal that the email is unknown.
  const valid = await passwordService.verifyPassword(
    password,
    account?.passwordHash ?? (await dummyHash()),
  );
  if (!account || !valid) throw new AppError(401, INVALID_LOGIN);
  // Only after the password is right, so a stranger can't find out that an account is blocked.
  if (isBlocked(account)) throw new AppError(403, ACCOUNT_BLOCKED);

  return loginResponse(found.role, account.id);
}

/** The logged-in account, for the frontend to know who is logged in and in which role. */
export async function getAccount({ role, id }: Authenticated): Promise<AccountResponse> {
  const stored = await findAccountById(role, id);
  if (stored && isBlocked(stored)) throw new AppError(403, ACCOUNT_BLOCKED);
  const account = await findAccountResponse(role, id);
  if (!account) throw new AppError(401, 'Invalid or expired token');
  return account;
}

/**
 * Changes the password of the logged-in account. The current password is asked again, so someone
 * at an unlocked computer can't take over the account. For a representative this also ends the
 * "temporary password" state.
 */
export async function changePassword(
  { role, id }: Authenticated,
  { currentPassword, newPassword }: ChangePasswordInput,
): Promise<void> {
  const account = await findAccountById(role, id);
  if (!account) throw new AppError(401, 'Invalid or expired token');
  if (isBlocked(account)) throw new AppError(403, ACCOUNT_BLOCKED);
  if (!(await passwordService.verifyPassword(currentPassword, account.passwordHash))) {
    throw new AppError(400, 'The current password is not correct');
  }

  const passwordHash = await passwordService.hashPassword(newPassword);
  if (role === 'parent') await parentsRepository.updatePasswordHash(id, passwordHash);
  if (role === 'club_representative') {
    await clubRepresentativesRepository.updatePasswordHash(id, passwordHash);
  }
  if (role === 'administrator') await administratorsRepository.updatePasswordHash(id, passwordHash);
}

// ---------------------------------------------------------------------------

async function loginResponse(role: Role, id: number): Promise<LoginResponse> {
  return { token: createToken(role, id), account: await getAccount({ role, id }) };
}

function findAccountById(role: Role, id: number) {
  if (role === 'parent') return parentsRepository.findParentById(id);
  if (role === 'club_representative')
    return clubRepresentativesRepository.findRepresentativeById(id);
  return administratorsRepository.findAdministratorById(id);
}

// Built by hand per role, so a password hash can never leave the server.
async function findAccountResponse(role: Role, id: number): Promise<AccountResponse | null> {
  if (role === 'parent') {
    const parent = await parentsRepository.findParentById(id);
    return (
      parent && { role, id: parent.id, email: parent.email, name: parent.name, phone: parent.phone }
    );
  }
  if (role === 'club_representative') {
    const rep = await clubRepresentativesRepository.findRepresentativeById(id);
    return (
      rep && {
        role,
        id: rep.id,
        name: rep.name,
        email: rep.email,
        clubId: rep.clubId,
        mustChangePassword: rep.mustChangePassword,
      }
    );
  }
  const admin = await administratorsRepository.findAdministratorById(id);
  return admin && { role, id: admin.id, name: admin.name, email: admin.email };
}

// A parent is blocked on their own; a representative when their club is blocked. Administrators
// can't be blocked through the API.
function isBlocked(account: object): boolean {
  if ('blockedAt' in account) return account.blockedAt !== null;
  if ('club' in account) return (account.club as { blockedAt: Date | null }).blockedAt !== null;
  return false;
}

let dummyHashPromise: Promise<string> | undefined;
function dummyHash() {
  dummyHashPromise ??= passwordService.hashPassword('not-a-real-password');
  return dummyHashPromise;
}
