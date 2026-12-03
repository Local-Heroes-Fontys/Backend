import type { InterestStatus } from '../generated/prisma/enums';
import type { ActivityResponse } from './activities.types';
import type { ChildResponse } from './children.types';

/** An interest as the parent sees it: the full activity (as in GET /activities) and the child. */
export interface ParentInterestResponse {
  id: number;
  status: InterestStatus;
  /** ISO 8601 timestamp. */
  createdAt: string;
  activity: ActivityResponse;
  /** null = the parent showed interest without choosing a child. */
  child: ChildResponse | null;
}

/**
 * An interest as the club sees it. Only what the club needs to get in touch: the parent's email,
 * name and phone (null = not shared) and the child's (optional) name and age. Never the parent's
 * id, the child's birth month, the child's favourite sports (personal, only used to filter for the
 * parent) or other children.
 */
export interface ClubInterestResponse {
  id: number;
  status: InterestStatus;
  /** ISO 8601 timestamp. */
  createdAt: string;
  activity: { id: number; name: string };
  parent: { email: string; name: string | null; phone: string | null };
  child: {
    name: string | null;
    birthYear: number;
    age: number;
  } | null;
}
