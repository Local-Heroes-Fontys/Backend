import type {
  Authenticated,
  AuthenticatedAdministrator,
  AuthenticatedParent,
  AuthenticatedRepresentative,
} from './auth.types';

// Tells TypeScript that these fields exist. They are set by the require* middleware.
declare global {
  namespace Express {
    interface Request {
      account?: Authenticated;
      parent?: AuthenticatedParent;
      clubRepresentative?: AuthenticatedRepresentative;
      administrator?: AuthenticatedAdministrator;
    }
  }
}
