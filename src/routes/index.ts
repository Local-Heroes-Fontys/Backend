import { Router } from 'express';

import { activityRoutes } from './activities.routes';
import { adminRoutes } from './admin.routes';
import { authRoutes } from './auth.routes';
import { childRoutes } from './children.routes';
import { eligibilityRoutes } from './eligibility.routes';
import { clubRoutes, ownClubRoutes } from './clubs.routes';
import { fundRoutes } from './funds.routes';
import { healthRoutes } from './health.routes';
import { profileRoutes } from './parents.routes';
import { clubInterestRoutes, parentInterestRoutes } from './interests.routes';
import { savedActivityRoutes } from './savedActivities.routes';
import { sportRoutes } from './sports.routes';
import { statisticEventRoutes } from './statistics.routes';

export const apiRoutes = Router();

// Public (reading only; writes inside these routers need a token).
apiRoutes.use('/health', healthRoutes);
apiRoutes.use('/auth', authRoutes);
apiRoutes.use('/sports', sportRoutes);
apiRoutes.use('/clubs', clubRoutes);
apiRoutes.use('/activities', activityRoutes);
apiRoutes.use('/funds', fundRoutes);
// What visitors and parents do, counted without saying who (the admin statistics).
apiRoutes.use('/statistics', statisticEventRoutes);

// Logged-in parents only.
apiRoutes.use('/eligibility-questionnaire', eligibilityRoutes);

// /me: the logged-in account's own data. The owner always comes from the token, never from the
// URL, so nobody can reach another family's or another club's data here. Each router checks the
// role itself (requireParent or requireClubRepresentative).
apiRoutes.use('/me/children/:childId/saved-activities', savedActivityRoutes);
apiRoutes.use('/me/children', childRoutes);
apiRoutes.use('/me/interests', parentInterestRoutes);
apiRoutes.use('/me/profile', profileRoutes);
// Before /me/club, which would otherwise see these requests first.
apiRoutes.use('/me/club/interests', clubInterestRoutes);
apiRoutes.use('/me/club', ownClubRoutes);

// Administrators only.
apiRoutes.use('/admin', adminRoutes);
