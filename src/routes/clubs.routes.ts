import { Router } from 'express';

import * as clubsController from '../controllers/clubs.controller';
import { requireClubRepresentative } from '../middleware/requireClubRepresentative';

export const clubRoutes = Router();

// Reading is public, but only shows APPROVED clubs. There is no public sign-up for clubs: an
// administrator creates them (POST /api/admin/clubs).
clubRoutes.get('/', clubsController.listClubs);
clubRoutes.get('/:id', clubsController.getClub);

// The logged-in representative's own club, mounted at /api/me/club. The club comes from the token,
// so a representative can't reach another club here.
export const ownClubRoutes = Router();

ownClubRoutes.use(requireClubRepresentative);
ownClubRoutes.get('/', clubsController.getOwnClub);
ownClubRoutes.put('/', clubsController.updateOwnClub);
// All of the club's activities, also PENDING and REJECTED ones that parents don't see.
ownClubRoutes.get('/activities', clubsController.listOwnActivities);
