import { AppError } from '../errors/AppError';
import type { ActivityWithRelations } from '../repositories/activities.repository';
import * as activitiesRepository from '../repositories/activities.repository';
import * as childrenRepository from '../repositories/children.repository';
import * as parentsRepository from '../repositories/parents.repository';
import * as savedActivitiesRepository from '../repositories/savedActivities.repository';
import type { SavedActivityResponse } from '../types/savedActivities.types';
import { toActivityResponse } from './activities.service';

// EN: For now the parent comes from the URL, just like for children. Every function first checks
// that the parent exists and that the child belongs to that parent. Once parents can log in, a
// check is added that the logged-in parent is this parent.
// NL: Voor nu komt de ouder uit de URL, net als bij kinderen. Elke functie controleert eerst of de
// ouder bestaat en of het kind bij die ouder hoort. Zodra ouders kunnen inloggen, komt er een
// controle bij dat de ingelogde ouder deze ouder is.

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
  if (!(await activitiesRepository.activityExists(activityId))) {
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

// EN: An unknown parent gives "Parent not found", just like the children routes. A child of another
// parent gives "Child not found", so we don't reveal that the child exists.
// NL: Een onbekende ouder geeft "Parent not found", net als bij de routes voor kinderen. Een kind
// van een andere ouder geeft "Child not found", zodat we niet verraden dat het kind bestaat.
async function assertOwnChild(parentId: number, childId: number) {
  if (!(await parentsRepository.findParentById(parentId))) {
    throw new AppError(404, 'Parent not found');
  }
  if (!(await childrenRepository.findOwnChild(parentId, childId))) {
    throw new AppError(404, 'Child not found');
  }
}

function toSavedActivityResponse(saved: {
  savedAt: Date;
  activity: ActivityWithRelations;
}): SavedActivityResponse {
  return { savedAt: saved.savedAt.toISOString(), activity: toActivityResponse(saved.activity) };
}
