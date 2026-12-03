import { z } from 'zod';

import {
  emailSchema,
  idParamsSchema,
  optionalText,
  paginationQuerySchema,
  passwordSchema,
} from './common.validator';

// Digits, spaces, dashes and brackets, optionally starting with "+". At most 20 characters,
// e.g. "040 123 4567" or "+31 (0)40-1234567".
const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{5,18}$/, 'Use a phone number like 040 123 4567');

/**
 * The club details, for creating and for PUT (which replaces all of them, so leaving out an
 * optional field on PUT clears it). Only the name and address are required: a club may choose not
 * to share a description or contact details. Unknown fields (such as `approvalStatus`) are removed:
 * a club can't approve itself.
 */
export const clubBodySchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: optionalText(z.string().trim().min(10).max(5000)),
  address: z.string().trim().min(5).max(255),
  contactName: optionalText(z.string().trim().min(2).max(100)),
  contactPhone: optionalText(phoneSchema),
  contactEmail: optionalText(emailSchema),
});

/**
 * A representative created by an administrator. The administrator chooses a temporary password and
 * passes it on; the representative must replace it at the first login.
 */
export const newRepresentativeBodySchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  temporaryPassword: passwordSchema,
});

/** Body for POST /api/admin/clubs: the club and the representative who will manage it. */
export const createClubBodySchema = z.object({
  club: clubBodySchema,
  representative: newRepresentativeBodySchema,
});

export const listClubsQuerySchema = paginationQuerySchema;
export const clubIdParamsSchema = idParamsSchema;

export type ClubInput = z.infer<typeof clubBodySchema>;
export type CreateClubInput = z.infer<typeof createClubBodySchema>;
export type NewRepresentativeInput = z.infer<typeof newRepresentativeBodySchema>;
export type ListClubsQuery = z.infer<typeof listClubsQuerySchema>;
