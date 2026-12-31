import type { Request, Response } from 'express';

import { getOptionalAccount } from '../middleware/requireAccount';
import * as statisticEventsService from '../services/statisticEvents.service';
import * as statisticsService from '../services/statistics.service';
import {
  statisticEventBodySchema,
  statisticsClubParamsSchema,
  statisticsQuerySchema,
} from '../validators/statistics.validator';

// Each handler: validate the input with `.parse()`, call the service, send the result.

// 201: the event is stored (or, for a club or an administrator, ignored with `recorded: 0`).
export async function recordEvent(req: Request, res: Response) {
  const input = statisticEventBodySchema.parse(req.body);
  const result = await statisticEventsService.recordEvent(
    input,
    getOptionalAccount(req),
    req.get('user-agent'),
  );
  res.status(201).json(result);
}

export async function getOverview(req: Request, res: Response) {
  const query = statisticsQuerySchema.parse(req.query);
  res.json(await statisticsService.getOverview(query));
}

export async function getDemand(req: Request, res: Response) {
  const query = statisticsQuerySchema.parse(req.query);
  res.json(await statisticsService.getDemand(query));
}

export async function getClubs(req: Request, res: Response) {
  const query = statisticsQuerySchema.parse(req.query);
  res.json(await statisticsService.getClubs(query));
}

export async function getClub(req: Request, res: Response) {
  const { id } = statisticsClubParamsSchema.parse(req.params);
  const query = statisticsQuerySchema.parse(req.query);
  res.json(await statisticsService.getClub(id, query));
}

export async function getFunding(req: Request, res: Response) {
  const query = statisticsQuerySchema.parse(req.query);
  res.json(await statisticsService.getFunding(query));
}

export async function getOffer(_req: Request, res: Response) {
  res.json(await statisticsService.getOffer());
}

export async function getClubReport(req: Request, res: Response) {
  const { id } = statisticsClubParamsSchema.parse(req.params);
  const query = statisticsQuerySchema.parse(req.query);
  res.json(await statisticsService.getClubReport(id, query));
}

export async function getDemandReport(req: Request, res: Response) {
  const query = statisticsQuerySchema.parse(req.query);
  res.json(await statisticsService.getDemandReport(query));
}
