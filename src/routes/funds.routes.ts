import { Router } from 'express';

import * as fundsController from '../controllers/funds.controller';

export const fundRoutes = Router();

// Public, so parents can find financial help without an account. Administrators manage the funds
// under /api/admin/funds.
fundRoutes.get('/', fundsController.listFunds);
fundRoutes.get('/:id', fundsController.getFund);
