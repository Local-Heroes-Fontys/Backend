import type { ActivityResponse } from './activities.types';

/**
 * EN: A saved activity as sent to the client. `activity` has the same shape as in GET /activities.
 * NL: Een opgeslagen activiteit zoals die naar de client gaat. `activity` heeft dezelfde vorm als
 * in GET /activities.
 */
export interface SavedActivityResponse {
  savedAt: string;
  activity: ActivityResponse;
}
