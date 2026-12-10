import { z } from 'zod';

import { activityFiltersSchema } from './activities.validator';
import { ApprovalStatus } from '../generated/prisma/enums';
import { idParamsSchema, optionalText, paginationQuerySchema } from './common.validator';

// For the review queues: `?approvalStatus=PENDING` shows what still needs a decision. Without it,
// administrators see everything. NEEDS_CHANGES exists only for activities.
export const adminListClubsQuerySchema = paginationQuerySchema.extend({
  approvalStatus: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
});

export const adminListActivitiesQuerySchema = activityFiltersSchema.omit({ childId: true }).extend({
  approvalStatus: z.enum(ApprovalStatus).optional(),
});

/** Body for reviewing a club. Club details are not reviewed in the normal flow (see clubs.md). */
export const reviewBodySchema = z.object({
  approvalStatus: z.enum(['APPROVED', 'REJECTED']),
});

// Trimmed; blank becomes null, so "no note" is always stored the same way.
const reviewNoteSchema = optionalText(z.string().trim().min(3).max(1000));

/**
 * Body for reviewing an activity. NEEDS_CHANGES needs a note that tells the club what to change;
 * REJECTED may have one; APPROVED has none (a note sent with it is refused, so nothing gets lost
 * silently). Going back to PENDING happens only when the club edits the activity.
 * `updatedAt` is the activity's `updatedAt` as the administrator saw it (from the activity
 * response), so a decision is never about a version they didn't see (409 when it changed).
 */
export const activityReviewBodySchema = z
  .object({
    approvalStatus: z.enum(['APPROVED', 'REJECTED', 'NEEDS_CHANGES']),
    reviewNote: reviewNoteSchema,
    updatedAt: z.iso.datetime().transform((value) => new Date(value)),
  })
  .superRefine(({ approvalStatus, reviewNote }, ctx) => {
    if (approvalStatus === 'NEEDS_CHANGES' && reviewNote === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['reviewNote'],
        message: 'Write what the club must change',
      });
    }
    if (approvalStatus === 'APPROVED' && reviewNote !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['reviewNote'],
        message: 'An approved activity has no review note',
      });
    }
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
export type ActivityReviewInput = z.infer<typeof activityReviewBodySchema>;
export type AdminListParentsQuery = z.infer<typeof adminListParentsQuerySchema>;
