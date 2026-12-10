import { AppError } from '../errors/AppError';
import type { ActivityWithRelations } from '../repositories/activities.repository';
import * as activitiesRepository from '../repositories/activities.repository';
import * as childrenRepository from '../repositories/children.repository';
import * as savedActivitiesRepository from '../repositories/savedActivities.repository';
import type { SavedActivityResponse } from '../types/savedActivities.types';
import { isVisibleToParents, toPublicActivityResponse } from './activities.service';

// EN: The parent comes from the token (see requireParent). Every function first checks that the
// child belongs to that parent.
// NL: De ouder komt uit het token (zie requireParent). Elke functie controleert eerst of het kind
// bij die ouder hoort.

/**
 * EN: `created` is false when the activity was already saved for this child.
 * NL: `created` is false als de activiteit al was opgeslagen voor dit kind.
 */
export async function saveActivity(
  parentId: number,
  childId: number,
  activityId: number,
): Promise<{ savedActivity: SavedActivityResponse; created: boolean }> {
  await assertOwnChild(parentId, childId);
  // EN: Only activities parents can see, so a pending activity (or a pending change) never shows
  // up in the response.
  // NL: Alleen activiteiten die ouders kunnen zien, zodat een activiteit (of wijziging) die nog
  // wordt beoordeeld nooit in het antwoord staat.
  const activity = await activitiesRepository.findActivityById(activityId);
  if (!activity || !isVisibleToParents(activity)) {
    throw new AppError(404, 'Activity not found');
  }
  const { saved, created } = await savedActivitiesRepository.saveActivity(childId, activityId);
  return { savedActivity: toSavedActivityResponse(saved), created };
}

export async function removeSavedActivity(
  parentId: number,
  childId: number,
  activityId: number,
): Promise<void> {
  await assertOwnChild(parentId, childId);
  if (!(await savedActivitiesRepository.removeSavedActivity(childId, activityId))) {
    throw new AppError(404, 'This activity is not saved for this child');
  }
}

export async function listSavedActivities(
  parentId: number,
  childId: number,
): Promise<SavedActivityResponse[]> {
  await assertOwnChild(parentId, childId);
  const saved = await savedActivitiesRepository.findSavedActivities(childId);
  return saved.map(toSavedActivityResponse);
}

// EN: A child of another parent gives "Child not found", so we don't reveal that the child exists.
// NL: Een kind van een andere ouder geeft "Child not found", zodat we niet verraden dat het kind
// bestaat.
async function assertOwnChild(parentId: number, childId: number) {
  if (!(await childrenRepository.findOwnChild(parentId, childId))) {
    throw new AppError(404, 'Child not found');
  }
}

function toSavedActivityResponse(saved: {
  savedAt: Date;
  activity: ActivityWithRelations;
}): SavedActivityResponse {
  return {
    savedAt: saved.savedAt.toISOString(),
    activity: toPublicActivityResponse(saved.activity),
  };
}
