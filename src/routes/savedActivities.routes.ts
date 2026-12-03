import { Router } from 'express';

import * as savedActivitiesController from '../controllers/savedActivities.controller';
import { requireParent } from '../middleware/requireParent';

// EN: Mounted at /api/me/children/:childId/saved-activities. mergeParams makes `:childId` available
// here. PUT instead of POST: saving the same activity twice gives the same result (one entry).
// NL: Gekoppeld aan /api/me/children/:childId/saved-activities. mergeParams maakt `:childId` hier
// beschikbaar. PUT in plaats van POST: dezelfde activiteit twee keer opslaan geeft één rij.
export const savedActivityRoutes = Router({ mergeParams: true });

savedActivityRoutes.use(requireParent);
savedActivityRoutes.get('/', savedActivitiesController.listSavedActivities);
savedActivityRoutes.put('/:activityId', savedActivitiesController.saveActivity);
savedActivityRoutes.delete('/:activityId', savedActivitiesController.removeSavedActivity);
