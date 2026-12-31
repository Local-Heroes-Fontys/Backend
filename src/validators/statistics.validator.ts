import { z } from 'zod';

import { ContactChannel } from '../generated/prisma/enums';
import { idParamsSchema } from './common.validator';

// A body never contains anything about a person: no name, email, free text or id of a device.
// Unknown fields are removed, so something sent by mistake isn't stored either.

const idSchema = z.number().int().positive();

// The age filter of the activity list accepts 0 to 99 (activities.validator.ts), so the same here.
const searchEventSchema = z
  .object({
    type: z.literal('SEARCH'),
    sportId: idSchema.optional(),
    age: z.number().int().min(0).max(99).optional(),
    // The child filter: the server records the child's age, never the child.
    childId: idSchema.optional(),
    // The `total` of the list the parent saw.
    resultCount: z.number().int().min(0).max(1_000_000),
  })
  .superRefine((event, ctx) => {
    if (event.sportId === undefined && event.age === undefined && event.childId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['sportId'],
        message: 'A search has a sportId, an age or a childId',
      });
    }
    if (event.age !== undefined && event.childId !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['age'],
        message: 'Use either childId or age, not both',
      });
    }
  });

/** Body for POST /api/statistics/events: one event, chosen by `type`. */
export const statisticEventBodySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('VISIT') }),
  searchEventSchema,
  z.object({
    type: z.literal('LISTING_IMPRESSION'),
    // The activities of one loaded results page; 50 is the largest page size.
    activityIds: z.array(idSchema).min(1).max(50),
  }),
  z.object({ type: z.literal('DETAIL_VIEW'), activityId: idSchema, fromResults: z.boolean() }),
  z.object({
    type: z.literal('CONTACT_CLICK'),
    activityId: idSchema,
    channel: z.enum(ContactChannel),
  }),
  z.object({ type: z.literal('FUNDING_INFO_VIEW') }),
  z.object({ type: z.literal('FUND_LINK_CLICK'), fundId: idSchema }),
]);

/** `?month=2026-11`: the month to report on. Without it, the current month. */
export const statisticsQuerySchema = z.object({
  month: z
    .string()
    .regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Use a month like 2026-11')
    .optional(),
});

export const statisticsClubParamsSchema = idParamsSchema;

export type StatisticEventInput = z.infer<typeof statisticEventBodySchema>;
export type StatisticsQuery = z.infer<typeof statisticsQuerySchema>;
