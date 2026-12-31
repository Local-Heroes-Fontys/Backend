import type { ApprovalStatus } from '../generated/prisma/enums';

/** The club fields a representative fills in, both when registering and when editing. */
export interface ClubData {
  name: string;
  /** null = the club chose not to share it. Same for the contact fields. */
  description: string | null;
  address: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
}

/** What the repository needs to save a representative. Only ever a hash, never the password. */
export interface NewRepresentativeData {
  name: string;
  email: string;
  passwordHash: string;
  /** True for a temporary password chosen by an administrator. */
  mustChangePassword: boolean;
}

// What the API sends back. Like the activity responses, these are separate from the database
// models on purpose, so a password hash can never leak by accident.

export interface ClubResponse {
  id: number;
  name: string;
  /** null = the club chose not to share it. Same for the contact fields. */
  description: string | null;
  address: string;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  /** Clubs are created APPROVED by an administrator; only an administrator changes this. */
  approvalStatus: ApprovalStatus;
  /** True when an administrator blocked the club. The public never sees a blocked club. */
  blocked: boolean;
}

/**
 * What everyone sees of a club (`/api/clubs`): no contact details. Parents reach a club only with
 * "Toon interesse", so the club gets the request and can follow it up in the app.
 */
export type PublicClubResponse = Omit<
  ClubResponse,
  'contactName' | 'contactPhone' | 'contactEmail'
>;

export interface RepresentativeResponse {
  id: number;
  name: string;
  email: string;
  /** True until the representative replaced the temporary password. */
  mustChangePassword: boolean;
}

export interface CreateClubResponse {
  club: ClubResponse;
  representative: RepresentativeResponse;
}
