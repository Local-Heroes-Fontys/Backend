import { Router } from 'express';

import * as interestsController from '../controllers/interests.controller';
import { requireClubRepresentative } from '../middleware/requireClubRepresentative';

// A parent's own interests. mergeParams: makes `:parentId` from routes/index.ts available here.
// No login yet: the parent comes from the URL, like for children.
export const parentInterestRoutes = Router({ mergeParams: true });

parentInterestRoutes.get('/', interestsController.listParentInterests);
parentInterestRoutes.post('/', interestsController.createInterest);
parentInterestRoutes.delete('/:id', interestsController.deleteInterest);

// The interests in the activities of the logged-in representative's club.
export const clubInterestRoutes = Router();

clubInterestRoutes.use(requireClubRepresentative);
clubInterestRoutes.get('/', interestsController.listClubInterests);
clubInterestRoutes.put('/:id/status', interestsController.updateInterestStatus);
