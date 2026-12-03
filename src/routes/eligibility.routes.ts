import { Router } from 'express';

import * as eligibilityController from '../controllers/eligibility.controller';
import { requireParent } from '../middleware/requireParent';

// Mounted at /api/eligibility-questionnaire: the Jeugdfonds questionnaire. Only for logged-in
// parents (BPMN v3: doing the questionnaire asks a visitor to sign up first).
export const eligibilityRoutes = Router();

eligibilityRoutes.use(requireParent);
eligibilityRoutes.get('/', eligibilityController.listQuestions);
eligibilityRoutes.post('/', eligibilityController.checkEligibility);
