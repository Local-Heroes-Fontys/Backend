import type { Request, Response } from 'express';

import { getAdministrator } from '../middleware/requireAdministrator';
import * as activitiesService from '../services/activities.service';
import * as clubsService from '../services/clubs.service';
import * as fundsService from '../services/funds.service';
import * as sportsService from '../services/sports.service';
import * as parentsService from '../services/parents.service';
import {
  activityReviewBodySchema,
  adminIdParamsSchema,
  adminListActivitiesQuerySchema,
  adminListClubsQuerySchema,
  adminListParentsQuerySchema,
  blockBodySchema,
  reviewBodySchema,
} from '../validators/admin.validator';
import { createClubBodySchema, newRepresentativeBodySchema } from '../validators/clubs.validator';
import { fundBodySchema, fundIdParamsSchema } from '../validators/funds.validator';
import { sportBodySchema, sportIdParamsSchema } from '../validators/sports.validator';

// Each handler: validate the input with `.parse()`, call the service, send the result.

export async function listClubs(req: Request, res: Response) {
  const query = adminListClubsQuerySchema.parse(req.query);
  res.json(await clubsService.listClubsForAdmin(query));
}

export async function getClub(req: Request, res: Response) {
  const { id } = adminIdParamsSchema.parse(req.params);
  res.json(await clubsService.getClubForAdmin(id));
}

export async function createClub(req: Request, res: Response) {
  const input = createClubBodySchema.parse(req.body);
  res.status(201).json(await clubsService.createClub(input, getAdministrator(req)));
}

export async function addRepresentative(req: Request, res: Response) {
  const { id } = adminIdParamsSchema.parse(req.params);
  const input = newRepresentativeBodySchema.parse(req.body);
  res.status(201).json(await clubsService.addRepresentative(id, input));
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
  const input = activityReviewBodySchema.parse(req.body);
  res.json(await activitiesService.reviewActivity(id, input, getAdministrator(req)));
}

export async function createFund(req: Request, res: Response) {
  const input = fundBodySchema.parse(req.body);
  res.status(201).json(await fundsService.createFund(input));
}

export async function updateFund(req: Request, res: Response) {
  const { id } = fundIdParamsSchema.parse(req.params);
  const input = fundBodySchema.parse(req.body);
  res.json(await fundsService.updateFund(id, input));
}

export async function deleteFund(req: Request, res: Response) {
  const { id } = fundIdParamsSchema.parse(req.params);
  await fundsService.deleteFund(id);
  res.status(204).end();
}

// Blocking is separate from approving: it takes a whole club or a parent's account offline.

export async function setClubBlocked(req: Request, res: Response) {
  const { id } = adminIdParamsSchema.parse(req.params);
  const { blocked } = blockBodySchema.parse(req.body);
  res.json(await clubsService.setClubBlocked(id, blocked));
}

export async function listParents(req: Request, res: Response) {
  const query = adminListParentsQuerySchema.parse(req.query);
  res.json(await parentsService.listParentsForAdmin(query));
}

export async function setParentBlocked(req: Request, res: Response) {
  const { id } = adminIdParamsSchema.parse(req.params);
  const { blocked } = blockBodySchema.parse(req.body);
  res.json(await parentsService.setParentBlocked(id, blocked));
}

export async function createSport(req: Request, res: Response) {
  const input = sportBodySchema.parse(req.body);
  res.status(201).json(await sportsService.createSport(input));
}

export async function updateSport(req: Request, res: Response) {
  const { id } = sportIdParamsSchema.parse(req.params);
  const input = sportBodySchema.parse(req.body);
  res.json(await sportsService.updateSport(id, input));
}

export async function deleteSport(req: Request, res: Response) {
  const { id } = sportIdParamsSchema.parse(req.params);
  await sportsService.deleteSport(id);
  res.status(204).end();
}
