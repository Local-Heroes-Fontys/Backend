import { Router } from 'express';

import * as statisticsController from '../controllers/statistics.controller';
import { optionalAccount } from '../middleware/requireAccount';

/**
 * Mounted at /api/statistics. Public: visitors browse without an account, and their visits count
 * too. A token is optional; with one, a parent's child filter can be recorded (as an age) and the
 * events of club representatives and administrators are ignored.
 */
export const statisticEventRoutes = Router();

statisticEventRoutes.post('/events', optionalAccount, statisticsController.recordEvent);

/**
 * Mounted at /api/admin/statistics, after `requireAdministrator` in admin.routes.ts: only
 * administrators see the statistics. All take `?month=2026-11` except the offer, which is today.
 */
export const adminStatisticsRoutes = Router();

adminStatisticsRoutes.get('/overview', statisticsController.getOverview);
adminStatisticsRoutes.get('/demand', statisticsController.getDemand);
adminStatisticsRoutes.get('/clubs', statisticsController.getClubs);
adminStatisticsRoutes.get('/clubs/:id', statisticsController.getClub);
adminStatisticsRoutes.get('/funding', statisticsController.getFunding);
adminStatisticsRoutes.get('/offer', statisticsController.getOffer);
// Prepared for people outside the team (a club, the municipality): small numbers are hidden.
adminStatisticsRoutes.get('/reports/club/:id', statisticsController.getClubReport);
adminStatisticsRoutes.get('/reports/demand', statisticsController.getDemandReport);
