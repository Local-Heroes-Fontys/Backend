import type { SportResponse } from './activities.types';

/** What the repository needs to save a child. The parent is passed separately. */
export interface ChildData {
  name: string | null;
  birthYear: number;
  birthMonth: number;
  /** Replaces all favourite sports of the child. The ids must exist (checked in the service). */
  favouriteSportIds: number[];
}

/** A child as sent to the parent. */
export interface ChildResponse {
  id: number;
  name: string | null;
  birthYear: number;
  /** 1-12. null only for a child added before the month was asked. */
  birthMonth: number | null;
  /** Today's age, worked out from the year and month (see childAge in children.service.ts). */
  age: number;
  /** Sorted by name. Empty = no preference. */
  favouriteSports: SportResponse[];
}
