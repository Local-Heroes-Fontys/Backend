import type {
  ApprovalStatus,
  CostFrequency,
  LocationType,
  Weekday,
} from '../generated/prisma/enums';
import type { PaginatedResponse } from './common.types';

/**
 * The data the repository needs to save an activity. It is defined here, not taken from the
 * validator, so the database layer doesn't depend on what the HTTP request looks like.
 * The validated request (ActivityInput) has the same fields, so the service can pass it straight on.
 */
export interface ActivityData {
  name: string;
  description: string;
  sportId: number;
  minAge: number;
  maxAge: number;
  locationType: LocationType;
  location: string;
  /** At least one weekly time slot, times as "HH:mm". */
  schedules: ScheduleData[];
  /** Amounts are decimal strings like "12.50", never JavaScript numbers. */
  costItems: { type: string; amount: string; frequency: CostFrequency }[];
}

export interface ScheduleData {
  dayOfWeek: Weekday;
  startTime: string;
  endTime: string;
}

// What the API sends back. These are separate from the database models on purpose: we choose
// exactly which fields leave the server, and a database change doesn't silently change the API.

export interface SportResponse {
  id: number;
  name: string;
}

/** One weekly time slot, e.g. { dayOfWeek: "WEDNESDAY", startTime: "17:00", endTime: "18:30" }. */
export interface ScheduleResponse extends ScheduleData {
  id: number;
}

export interface CostItemResponse {
  id: number;
  /** Free text chosen by the club, e.g. "Contributie". */
  type: string;
  /** Euros as a string with 2 decimals, e.g. "12.50", so no precision is lost in JSON. */
  amount: string;
  frequency: CostFrequency;
}

export interface ActivityResponse {
  id: number;
  name: string;
  description: string;
  sport: SportResponse;
  club: {
    id: number;
    name: string;
    address: string;
    /** null = the club chose not to share it. */
    contactName: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
  };
  minAge: number;
  maxAge: number;
  locationType: LocationType;
  location: string;
  /** Sorted from Monday to Sunday, then by start time. */
  schedules: ScheduleResponse[];
  /** Empty list = free activity. There is deliberately no total, see README. */
  costItems: CostItemResponse[];
  /** New and changed activities are PENDING until an administrator reviews them. */
  approvalStatus: ApprovalStatus;
  /**
   * The administrator's note to the club: always set with NEEDS_CHANGES, sometimes with REJECTED,
   * otherwise null (so parents, who only see APPROVED activities, never see one).
   */
  reviewNote: string | null;
  /** ISO 8601 timestamps, e.g. "2026-11-15T10:18:25.000Z". */
  createdAt: string;
  updatedAt: string;
}

/**
 * GET /api/activities. Without a login `preview` is true and `data` holds only the first
 * PREVIEW_SIZE activities; `pagination.total` still counts all matches, so the frontend can show
 * the rest blurred with "Sign up to see more".
 */
export interface ActivityListResponse extends PaginatedResponse<ActivityResponse> {
  preview: boolean;
}
