import { Router } from 'express';

import * as interestsController from '../controllers/interests.controller';
import { requireClubRepresentative } from '../middleware/requireClubRepresentative';
import { requireParent } from '../middleware/requireParent';

// Mounted at /api/me/interests: the logged-in parent's own interests.
export const parentInterestRoutes = Router();

parentInterestRoutes.use(requireParent);
parentInterestRoutes.get('/', interestsController.listParentInterests);
parentInterestRoutes.post('/', interestsController.createInterest);
parentInterestRoutes.delete('/:id', interestsController.deleteInterest);

// Mounted at /api/me/club/interests: the interests in the logged-in representative's club.
export const clubInterestRoutes = Router();

clubInterestRoutes.use(requireClubRepresentative);
clubInterestRoutes.get('/', interestsController.listClubInterests);
clubInterestRoutes.put('/:id/status', interestsController.updateInterestStatus);
