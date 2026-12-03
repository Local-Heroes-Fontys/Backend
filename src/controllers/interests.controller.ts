import type { Request, Response } from 'express';

import { getClubRepresentative } from '../middleware/requireClubRepresentative';
import { getParent } from '../middleware/requireParent';
import * as interestsService from '../services/interests.service';
import {
  createInterestBodySchema,
  interestIdParamsSchema,
  interestStatusBodySchema,
  listClubInterestsQuerySchema,
} from '../validators/interests.validator';

// Each handler: validate the input with `.parse()`, call the service, send the result.

// Parent: /api/me/interests (the parent comes from the token)

export async function listParentInterests(req: Request, res: Response) {
  res.json({ data: await interestsService.listParentInterests(getParent(req).id) });
}

export async function createInterest(req: Request, res: Response) {
  const input = createInterestBodySchema.parse(req.body);
  res.status(201).json(await interestsService.createInterest(getParent(req).id, input));
}

export async function deleteInterest(req: Request, res: Response) {
  const { id } = interestIdParamsSchema.parse(req.params);
  await interestsService.deleteInterest(getParent(req).id, id);
  res.status(204).end();
}

// Club representative: /api/me/club/interests (the club comes from the token)

export async function listClubInterests(req: Request, res: Response) {
  const query = listClubInterestsQuerySchema.parse(req.query);
  res.json(await interestsService.listClubInterests(query, getClubRepresentative(req)));
}

export async function updateInterestStatus(req: Request, res: Response) {
  const { id } = interestIdParamsSchema.parse(req.params);
  const { status } = interestStatusBodySchema.parse(req.body);
  res.json(await interestsService.updateInterestStatus(id, status, getClubRepresentative(req)));
}
