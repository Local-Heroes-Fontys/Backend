import type { Request, Response } from 'express';

import { getParent } from '../middleware/requireParent';
import * as savedActivitiesService from '../services/savedActivities.service';
import {
  childParamsSchema,
  savedActivityParamsSchema,
} from '../validators/savedActivities.validator';

// EN: Each handler: check the URL with `.parse()` (invalid input becomes a 400 in errorHandler),
// call the service and send back the result.
// NL: Elke handler: controleer de URL met `.parse()` (foute invoer wordt een 400 in errorHandler),
// roep de service aan en stuur het resultaat terug.

export async function listSavedActivities(req: Request, res: Response) {
  const { childId } = childParamsSchema.parse(req.params);
  res.json({ data: await savedActivitiesService.listSavedActivities(getParent(req).id, childId) });
}

export async function saveActivity(req: Request, res: Response) {
  const { childId, activityId } = savedActivityParamsSchema.parse(req.params);
  const { savedActivity, created } = await savedActivitiesService.saveActivity(
    getParent(req).id,
    childId,
    activityId,
  );
  // EN: 201 when this request saved it, 200 when it was already saved.
  // NL: 201 als dit verzoek het heeft opgeslagen, 200 als het al was opgeslagen.
  res.status(created ? 201 : 200).json(savedActivity);
}

export async function removeSavedActivity(req: Request, res: Response) {
  const { childId, activityId } = savedActivityParamsSchema.parse(req.params);
  await savedActivitiesService.removeSavedActivity(getParent(req).id, childId, activityId);
  res.status(204).end();
}
