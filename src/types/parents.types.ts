/** What the repository needs to save a new parent. */
export interface CreateParentData extends Partial<ParentProfileData> {
  email: string;
  passwordHash: string;
}

/** The parent's own contact details. null = not shared. */
export interface ParentProfileData {
  name: string | null;
  phone: string | null;
}

/** GET and PUT /api/me/profile. The club sees these after the parent shows interest. */
export interface ParentProfileResponse extends ParentProfileData {
  id: number;
  email: string;
}

/** A parent account as an administrator sees it. Never the password hash or the children. */
export interface AdminParentResponse {
  id: number;
  email: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
  blocked: boolean;
}
