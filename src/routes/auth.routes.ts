import { Router } from 'express';

import * as authController from '../controllers/auth.controller';
import { requireAccount } from '../middleware/requireAccount';

export const authRoutes = Router();

// Public. Only parents sign up themselves; clubs get their account from an administrator
// (POST /api/admin/clubs) and administrators are created with `npm run admin:create`.
authRoutes.post('/parents/signup', authController.signupParent);
authRoutes.post('/parents/login', authController.loginParent);
authRoutes.post('/club-representatives/login', authController.loginClubRepresentative);
authRoutes.post('/administrators/login', authController.loginAdministrator);

// Any logged-in account.
authRoutes.get('/me', requireAccount, authController.getMe);
authRoutes.put('/password', requireAccount, authController.changePassword);
