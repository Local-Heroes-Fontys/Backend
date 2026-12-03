import { z } from 'zod';

import { listActivitiesQuerySchema } from './activities.validator';
import { idParamsSchema, paginationQuerySchema } from './common.validator';

// For the review queues: `?approvalStatus=PENDING` shows what still needs a decision. Without it,
// administrators see everything.
const approvalStatusFilter = z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional();

export const adminListClubsQuerySchema = paginationQuerySchema.extend({
  approvalStatus: approvalStatusFilter,
});

export const adminListActivitiesQuerySchema = listActivitiesQuerySchema.extend({
  approvalStatus: approvalStatusFilter,
});

/**
 * Body for the review endpoints. An administrator decides; going back to PENDING happens only when
 * the club changes its details.
 */
export const reviewBodySchema = z.object({
  approvalStatus: z.enum(['APPROVED', 'REJECTED']),
});

/** Body for PUT /api/admin/clubs/:id/blocked and /api/admin/parents/:id/blocked. */
export const blockBodySchema = z.object({
  blocked: z.boolean(),
});

// Query strings are text, so "true"/"false" are turned into booleans here.
const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

/** `?email=` finds accounts whose email contains the text; `?blocked=true` lists blocked ones. */
export const adminListParentsQuerySchema = paginationQuerySchema.extend({
  email: z.string().trim().toLowerCase().min(1).max(254).optional(),
  blocked: booleanQuery.optional(),
});

export const adminIdParamsSchema = idParamsSchema;

export type AdminListClubsQuery = z.infer<typeof adminListClubsQuerySchema>;
export type AdminListActivitiesQuery = z.infer<typeof adminListActivitiesQuerySchema>;
export type ReviewInput = z.infer<typeof reviewBodySchema>;
export type AdminListParentsQuery = z.infer<typeof adminListParentsQuerySchema>;
