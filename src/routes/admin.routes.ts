import { Router } from 'express';

import * as adminController from '../controllers/admin.controller';
import { requireAdministrator } from '../middleware/requireAdministrator';

export const adminRoutes = Router();

// Everything here is for administrators only. Unlike the public routes, these show clubs and
// activities with any approval status.
adminRoutes.use(requireAdministrator);

adminRoutes.get('/clubs', adminController.listClubs);
adminRoutes.get('/clubs/:id', adminController.getClub);
adminRoutes.put('/clubs/:id/approval-status', adminController.reviewClub);

adminRoutes.get('/activities', adminController.listActivities);
adminRoutes.get('/activities/:id', adminController.getActivity);
adminRoutes.put('/activities/:id/approval-status', adminController.reviewActivity);
