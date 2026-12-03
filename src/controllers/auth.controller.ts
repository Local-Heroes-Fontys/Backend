import type { Request, Response } from 'express';

import { getAccount } from '../middleware/requireAccount';
import * as authService from '../services/auth.service';
import {
  changePasswordBodySchema,
  loginBodySchema,
  parentSignupBodySchema,
} from '../validators/auth.validator';

// Each handler: validate the input with `.parse()`, call the service, send the result.

export async function signupParent(req: Request, res: Response) {
  const input = parentSignupBodySchema.parse(req.body);
  res.status(201).json(await authService.signupParent(input));
}

/** One login for every role; the response says which role the account has. */
export async function login(req: Request, res: Response) {
  const input = loginBodySchema.parse(req.body);
  res.json(await authService.login(input));
}

export async function getMe(req: Request, res: Response) {
  res.json(await authService.getAccount(getAccount(req)));
}

export async function changePassword(req: Request, res: Response) {
  const input = changePasswordBodySchema.parse(req.body);
  await authService.changePassword(getAccount(req), input);
  res.status(204).end();
}
