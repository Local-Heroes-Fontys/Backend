import type { Request, Response } from 'express';

import { getParent } from '../middleware/requireParent';
import * as parentsService from '../services/parents.service';
import { parentProfileBodySchema } from '../validators/auth.validator';

// The logged-in parent's own profile. The parent always comes from the token.

export async function getOwnProfile(req: Request, res: Response) {
  res.json(await parentsService.getOwnProfile(getParent(req)));
}

export async function updateOwnProfile(req: Request, res: Response) {
  const input = parentProfileBodySchema.parse(req.body);
  res.json(await parentsService.updateOwnProfile(input, getParent(req)));
}
