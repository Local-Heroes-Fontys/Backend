import type { Request, Response } from 'express';

import { getClubRepresentative } from '../middleware/requireClubRepresentative';
import * as interestsService from '../services/interests.service';
import { parentIdParamsSchema } from '../validators/children.validator';
import {
  createInterestBodySchema,
  interestIdParamsSchema,
  interestStatusBodySchema,
  listClubInterestsQuerySchema,
  parentInterestParamsSchema,
} from '../validators/interests.validator';

// Each handler: validate the input with `.parse()`, call the service, send the result.

// Parent: /api/parents/:parentId/interests

export async function listParentInterests(req: Request, res: Response) {
  const { parentId } = parentIdParamsSchema.parse(req.params);
  res.json({ data: await interestsService.listParentInterests(parentId) });
}

export async function createInterest(req: Request, res: Response) {
  const { parentId } = parentIdParamsSchema.parse(req.params);
  const input = createInterestBodySchema.parse(req.body);
  res.status(201).json(await interestsService.createInterest(parentId, input));
}

export async function deleteInterest(req: Request, res: Response) {
  const { parentId, id } = parentInterestParamsSchema.parse(req.params);
  await interestsService.deleteInterest(parentId, id);
  res.status(204).end();
}

// Club representative: /api/interests

export async function listClubInterests(req: Request, res: Response) {
  const query = listClubInterestsQuerySchema.parse(req.query);
  res.json(await interestsService.listClubInterests(query, getClubRepresentative(req)));
}

export async function updateInterestStatus(req: Request, res: Response) {
  const { id } = interestIdParamsSchema.parse(req.params);
  const { status } = interestStatusBodySchema.parse(req.body);
  res.json(await interestsService.updateInterestStatus(id, status, getClubRepresentative(req)));
}
