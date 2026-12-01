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

export const adminIdParamsSchema = idParamsSchema;

export type AdminListClubsQuery = z.infer<typeof adminListClubsQuerySchema>;
export type AdminListActivitiesQuery = z.infer<typeof adminListActivitiesQuerySchema>;
export type ReviewInput = z.infer<typeof reviewBodySchema>;
