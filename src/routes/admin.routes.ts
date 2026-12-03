import { Router } from 'express';

import * as adminController from '../controllers/admin.controller';
import { requireAdministrator } from '../middleware/requireAdministrator';

export const adminRoutes = Router();

// Everything here is for administrators only. Unlike the public routes, these show clubs and
// activities with any approval status.
adminRoutes.use(requireAdministrator);

adminRoutes.get('/clubs', adminController.listClubs);
adminRoutes.get('/clubs/:id', adminController.getClub);
// Only administrators create club accounts. The club is APPROVED at once; the representative gets a
// temporary password and must change it at the first login.
adminRoutes.post('/clubs', adminController.createClub);
adminRoutes.post('/clubs/:id/representatives', adminController.addRepresentative);
adminRoutes.put('/clubs/:id/approval-status', adminController.reviewClub);

adminRoutes.get('/activities', adminController.listActivities);
adminRoutes.get('/activities/:id', adminController.getActivity);
adminRoutes.put('/activities/:id/approval-status', adminController.reviewActivity);

// Blocking takes a whole club or a parent's account offline. It is separate from approving and can
// be undone; nothing is deleted.
adminRoutes.put('/clubs/:id/blocked', adminController.setClubBlocked);
adminRoutes.get('/parents', adminController.listParents);
adminRoutes.put('/parents/:id/blocked', adminController.setParentBlocked);

// Financial help. Reading is public under /api/funds; only administrators manage the list.
adminRoutes.post('/funds', adminController.createFund);
adminRoutes.put('/funds/:id', adminController.updateFund);
adminRoutes.delete('/funds/:id', adminController.deleteFund);
