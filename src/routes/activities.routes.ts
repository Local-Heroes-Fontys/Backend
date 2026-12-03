import { Router } from 'express';

import * as activitiesController from '../controllers/activities.controller';
import { optionalAccount, requireAccount } from '../middleware/requireAccount';
import { requireClubRepresentative } from '../middleware/requireClubRepresentative';

export const activityRoutes = Router();

// Only approved activities of approved clubs are shown; administrators review the rest under
// /api/admin. Visitors without an account see a preview of the list (BPMN v3); the details, and the
// full list, need a login (any role).
activityRoutes.get('/', optionalAccount, activitiesController.listActivities);
activityRoutes.get('/:id', requireAccount, activitiesController.getActivity);

// Writing requires a logged-in club representative. Ownership is checked in the service.
activityRoutes.post('/', requireClubRepresentative, activitiesController.createActivity);
activityRoutes.put('/:id', requireClubRepresentative, activitiesController.updateActivity);
activityRoutes.delete('/:id', requireClubRepresentative, activitiesController.deleteActivity);
