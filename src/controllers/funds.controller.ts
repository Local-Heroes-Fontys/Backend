import type { Request, Response } from 'express';

import * as fundsService from '../services/funds.service';
import { fundIdParamsSchema } from '../validators/funds.validator';

// The public endpoints. Adding, changing and removing funds is in admin.controller.ts.

export async function listFunds(_req: Request, res: Response) {
  res.json({ data: await fundsService.listFunds() });
}

export async function getFund(req: Request, res: Response) {
  const { id } = fundIdParamsSchema.parse(req.params);
  res.json(await fundsService.getFund(id));
}
