import { z } from 'zod';

import { emailSchema, passwordSchema } from './common.validator';

/** Body for POST /api/auth/parents/signup. The new password follows the shared password rules. */
export const parentSignupBodySchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

/**
 * Body for every login. The password is not checked against the current password rules, so an
 * account made under older rules can still log in; only the length is limited, so the server never
 * hashes huge inputs.
 */
export const loginBodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const changePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: passwordSchema,
  })
  .refine((body) => body.newPassword !== body.currentPassword, {
    path: ['newPassword'],
    message: 'The new password must be different from the current one',
  });

export type ParentSignupInput = z.infer<typeof parentSignupBodySchema>;
export type LoginInput = z.infer<typeof loginBodySchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordBodySchema>;
