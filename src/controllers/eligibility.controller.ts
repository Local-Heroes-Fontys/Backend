import type { Request, Response } from 'express';

import * as eligibilityService from '../services/eligibility.service';
import { eligibilityBodySchema } from '../validators/eligibility.validator';

// Each handler: validate the input with `.parse()`, call the service, send the result.

export function listQuestions(_req: Request, res: Response) {
  res.json({ data: eligibilityService.listQuestions() });
}

// 200, not 201: nothing is created or stored, the answers only produce a result.
export async function checkEligibility(req: Request, res: Response) {
  const { answers } = eligibilityBodySchema.parse(req.body);
  res.json(await eligibilityService.checkEligibility(answers));
}
