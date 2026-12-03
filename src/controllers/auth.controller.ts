import type { Request, Response } from 'express';

import { getAccount } from '../middleware/requireAccount';
import * as authService from '../services/auth.service';
import type { Role } from '../services/auth.service';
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

/** One handler per role, so each login screen has its own URL and can't log in as another role. */
function loginAs(role: Role) {
  return async (req: Request, res: Response) => {
    const input = loginBodySchema.parse(req.body);
    res.json(await authService.login(role, input));
  };
}

export const loginParent = loginAs('parent');
export const loginClubRepresentative = loginAs('club_representative');
export const loginAdministrator = loginAs('administrator');

export async function getMe(req: Request, res: Response) {
  res.json(await authService.getAccount(getAccount(req)));
}

export async function changePassword(req: Request, res: Response) {
  const input = changePasswordBodySchema.parse(req.body);
  await authService.changePassword(getAccount(req), input);
  res.status(204).end();
}
