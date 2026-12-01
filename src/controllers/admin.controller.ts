import type { Request, Response } from 'express';

import { getAdministrator } from '../middleware/requireAdministrator';
import * as activitiesService from '../services/activities.service';
import * as clubsService from '../services/clubs.service';
import {
  adminIdParamsSchema,
  adminListActivitiesQuerySchema,
  adminListClubsQuerySchema,
  reviewBodySchema,
} from '../validators/admin.validator';

// Each handler: validate the input with `.parse()`, call the service, send the result.

export async function listClubs(req: Request, res: Response) {
  const query = adminListClubsQuerySchema.parse(req.query);
  res.json(await clubsService.listClubsForAdmin(query));
}

export async function getClub(req: Request, res: Response) {
  const { id } = adminIdParamsSchema.parse(req.params);
  res.json(await clubsService.getClubForAdmin(id));
}

export async function reviewClub(req: Request, res: Response) {
  const { id } = adminIdParamsSchema.parse(req.params);
  const input = reviewBodySchema.parse(req.body);
  res.json(await clubsService.reviewClub(id, input, getAdministrator(req)));
}

export async function listActivities(req: Request, res: Response) {
  const query = adminListActivitiesQuerySchema.parse(req.query);
  res.json(await activitiesService.listActivitiesForAdmin(query));
}

export async function getActivity(req: Request, res: Response) {
  const { id } = adminIdParamsSchema.parse(req.params);
  res.json(await activitiesService.getActivityForAdmin(id));
}

export async function reviewActivity(req: Request, res: Response) {
  const { id } = adminIdParamsSchema.parse(req.params);
  const input = reviewBodySchema.parse(req.body);
  res.json(await activitiesService.reviewActivity(id, input, getAdministrator(req)));
}
