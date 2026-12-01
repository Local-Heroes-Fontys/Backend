import type { AuthenticatedAdministrator, AuthenticatedRepresentative } from './auth.types';

// Tells TypeScript that these fields exist. They are set by requireClubRepresentative and
// requireAdministrator.
declare global {
  namespace Express {
    interface Request {
      clubRepresentative?: AuthenticatedRepresentative;
      administrator?: AuthenticatedAdministrator;
    }
  }
}
