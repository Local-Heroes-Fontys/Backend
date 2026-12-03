/** The logged-in club representative, as loaded from the database for this request. */
export interface AuthenticatedRepresentative {
  id: number;
  clubId: number;
}

/** The logged-in administrator, as loaded from the database for this request. */
export interface AuthenticatedAdministrator {
  id: number;
}
