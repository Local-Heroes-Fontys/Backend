import { Router } from 'express';

import * as parentsController from '../controllers/parents.controller';
import { requireParent } from '../middleware/requireParent';

// Mounted at /api/me/profile: the logged-in parent's contact details, which a club sees after the
// parent shows interest in one of its activities.
export const profileRoutes = Router();

profileRoutes.use(requireParent);
profileRoutes.get('/', parentsController.getOwnProfile);
profileRoutes.put('/', parentsController.updateOwnProfile);
