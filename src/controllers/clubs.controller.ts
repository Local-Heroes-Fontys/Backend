import type { Request, Response } from 'express';

import { getClubRepresentative } from '../middleware/requireClubRepresentative';
import * as activitiesService from '../services/activities.service';
import * as clubsService from '../services/clubs.service';
import { ownActivitiesQuerySchema } from '../validators/activities.validator';
import {
  clubBodySchema,
  clubIdParamsSchema,
  listClubsQuerySchema,
} from '../validators/clubs.validator';

// Each handler: validate the input with `.parse()`, call the service, send the result.
// Creating clubs is for administrators, see admin.controller.ts.

export async function listClubs(req: Request, res: Response) {
  const query = listClubsQuerySchema.parse(req.query);
  res.json(await clubsService.listClubs(query));
}

export async function getClub(req: Request, res: Response) {
  const { id } = clubIdParamsSchema.parse(req.params);
  res.json(await clubsService.getClub(id));
}

// The representative's own club: /api/me/club

export async function getOwnClub(req: Request, res: Response) {
  res.json(await clubsService.getOwnClub(getClubRepresentative(req)));
}

export async function updateOwnClub(req: Request, res: Response) {
  const input = clubBodySchema.parse(req.body);
  res.json(await clubsService.updateOwnClub(input, getClubRepresentative(req)));
}

export async function listOwnActivities(req: Request, res: Response) {
  const query = ownActivitiesQuerySchema.parse(req.query);
  res.json(await activitiesService.listOwnActivities(query, getClubRepresentative(req)));
}
