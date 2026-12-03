import type { Request, Response } from 'express';

import { getParent } from '../middleware/requireParent';
import * as childrenService from '../services/children.service';
import { childBodySchema, childIdParamsSchema } from '../validators/children.validator';

// Each handler: check the input with `.parse()` (invalid input throws an error that errorHandler
// turns into a 400), call the service and send back the result. The parent always comes from the
// token, so a parent can only reach their own children.

export async function listChildren(req: Request, res: Response) {
  res.json({ data: await childrenService.listChildren(getParent(req).id) });
}

export async function getChild(req: Request, res: Response) {
  const { id } = childIdParamsSchema.parse(req.params);
  res.json(await childrenService.getChild(getParent(req).id, id));
}

export async function createChild(req: Request, res: Response) {
  const input = childBodySchema.parse(req.body);
  res.status(201).json(await childrenService.createChild(input, getParent(req).id));
}

export async function updateChild(req: Request, res: Response) {
  const { id } = childIdParamsSchema.parse(req.params);
  const input = childBodySchema.parse(req.body);
  res.json(await childrenService.updateChild(getParent(req).id, id, input));
}

export async function deleteChild(req: Request, res: Response) {
  const { id } = childIdParamsSchema.parse(req.params);
  await childrenService.deleteChild(getParent(req).id, id);
  res.status(204).end();
}
