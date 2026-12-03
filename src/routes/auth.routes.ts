import { Router } from 'express';

import * as authController from '../controllers/auth.controller';
import { requireAccount } from '../middleware/requireAccount';

export const authRoutes = Router();

// Public. Only parents sign up themselves; clubs get their account from an administrator
// (POST /api/admin/clubs) and administrators are created with `npm run admin:create`.
authRoutes.post('/parents/signup', authController.signupParent);
// One login for every role: an email belongs to one account only, so it says who logs in.
authRoutes.post('/login', authController.login);

// Any logged-in account.
authRoutes.get('/me', requireAccount, authController.getMe);
authRoutes.put('/password', requireAccount, authController.changePassword);
