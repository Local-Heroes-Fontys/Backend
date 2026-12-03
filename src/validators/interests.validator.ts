import { z } from 'zod';

import { InterestStatus } from '../generated/prisma/enums';
import { parentIdParamsSchema } from './children.validator';
import { idParamsSchema, paginationQuerySchema } from './common.validator';

/**
 * Body for POST /api/parents/:parentId/interests. The child is optional: a parent may show interest
 * without saying for which child. Unknown fields (such as `status`) are removed: a new interest is
 * always NEW.
 */
export const createInterestBodySchema = z.object({
  activityId: z.number().int().positive(),
  // Missing and null both mean "no child", so it is always stored the same way (NULL).
  childId: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((childId) => childId ?? null),
});

export const parentInterestParamsSchema = parentIdParamsSchema.extend({
  id: z.coerce.number().int().positive(),
});

/** The club's list. `?status=NEW` shows who still has to be contacted. */
export const listClubInterestsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(InterestStatus).optional(),
  activityId: z.coerce.number().int().positive().optional(),
});

/** Body for PUT /api/interests/:id/status. Any status may follow any other, also back to NEW. */
export const interestStatusBodySchema = z.object({
  status: z.enum(InterestStatus),
});

export const interestIdParamsSchema = idParamsSchema;

export type CreateInterestInput = z.infer<typeof createInterestBodySchema>;
export type ListClubInterestsQuery = z.infer<typeof listClubInterestsQuerySchema>;
