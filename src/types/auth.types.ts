import type { Role } from '../services/auth.service';

/** Who a valid token belongs to: the role and the account id in that role's table. */
export interface Authenticated {
  role: Role;
  id: number;
}

/** The logged-in parent, as loaded from the database for this request. */
export interface AuthenticatedParent {
  id: number;
}

/** The logged-in club representative, as loaded from the database for this request. */
export interface AuthenticatedRepresentative {
  id: number;
  clubId: number;
}

/** The logged-in administrator, as loaded from the database for this request. */
export interface AuthenticatedAdministrator {
  id: number;
}

/** The logged-in account as sent to the client. Never contains a password hash. */
export type AccountResponse =
  | { role: 'parent'; id: number; email: string; name: string | null; phone: string | null }
  | {
      role: 'club_representative';
      id: number;
      name: string;
      email: string;
      clubId: number;
      /** True until the representative replaced the temporary password from the administrator. */
      mustChangePassword: boolean;
    }
  | { role: 'administrator'; id: number; name: string; email: string };

/** The response of sign-up and login. Send `token` as `Authorization: Bearer <token>`. */
export interface LoginResponse {
  token: string;
  account: AccountResponse;
}
