/** What the repository needs to save a new parent. */
export interface CreateParentData {
  email: string;
  passwordHash: string;
}

/** A parent account as an administrator sees it. Never the password hash or the children. */
export interface AdminParentResponse {
  id: number;
  email: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
  blocked: boolean;
}
