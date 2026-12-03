import { z } from 'zod';

import { ApprovalStatus, CostFrequency, LocationType, Weekday } from '../generated/prisma/enums';
import { idParamsSchema, paginationQuerySchema } from './common.validator';

// "HH:mm", 24-hour, e.g. "09:00" or "18:30".
const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use the HH:mm format, e.g. 18:30');

// Money is accepted as "12.50" (preferred) or 12.5 and kept as a string from here on. It is never
// turned into a JavaScript number, because numbers can't store most decimals exactly.
const amountSchema = z
  .union([z.string(), z.number()])
  .transform(String)
  .pipe(
    z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, 'Amount must be 0 or more with at most 2 decimals'),
  );

const costItemSchema = z.object({
  // Free text chosen by the club, e.g. "Contributie" or "Voetbalschoenen".
  type: z.string().trim().min(1).max(100),
  amount: amountSchema,
  // z.enum() with the Prisma enum rejects any value that is not in the database enum.
  frequency: z.enum(CostFrequency),
});

const scheduleSchema = z
  .object({
    dayOfWeek: z.enum(Weekday),
    startTime: timeSchema,
    endTime: timeSchema,
  })
  // Text comparison works because both times are zero-padded "HH:mm".
  .refine((slot) => slot.startTime < slot.endTime, {
    path: ['endTime'],
    message: 'endTime must be after startTime',
  });

type Schedule = z.infer<typeof scheduleSchema>;

// Two slots overlap when each one starts before the other ends. Touching slots (17:00-18:00 and
// 18:00-19:00) are fine.
function overlaps(a: Schedule, b: Schedule) {
  return a.dayOfWeek === b.dayOfWeek && a.startTime < b.endTime && b.startTime < a.endTime;
}

// At least one weekly slot; 14 is plenty (twice a day, every day) and keeps the input small.
const schedulesSchema = z
  .array(scheduleSchema)
  .min(1)
  .max(14)
  .superRefine((slots, ctx) => {
    slots.forEach((slot, i) => {
      if (slots.slice(0, i).some((earlier) => overlaps(earlier, slot))) {
        ctx.addIssue({
          code: 'custom',
          path: [i],
          message: 'This time slot overlaps another slot on the same day',
        });
      }
    });
  });

/**
 * Body for POST and PUT. PUT replaces the whole activity, so both use the same schema.
 * Unknown fields (such as `clubId`) are removed: the club always comes from the logged-in user.
 */
export const activityBodySchema = z
  .object({
    name: z.string().trim().min(3).max(150),
    description: z.string().trim().min(10).max(5000),
    sportId: z.number().int().positive(),
    minAge: z.number().int().min(0).max(99),
    maxAge: z.number().int().min(0).max(99),
    locationType: z.enum(LocationType),
    location: z.string().trim().min(3).max(255),
    schedules: schedulesSchema,
    // Required, but may be empty: an empty list means the activity is free.
    costItems: z.array(costItemSchema).max(20),
  })
  // Checks that compare two fields run after all fields are valid on their own.
  .refine((body) => body.minAge <= body.maxAge, {
    path: ['minAge'],
    message: 'minAge cannot be greater than maxAge',
  });

// Query strings are always text, so z.coerce turns "8" into 8 first.
export const activityFiltersSchema = paginationQuerySchema.extend({
  sportId: z.coerce.number().int().positive().optional(),
  clubId: z.coerce.number().int().positive().optional(),
  age: z.coerce.number().int().min(0).max(99).optional(),
  // Only for a logged-in parent: filters on that child's age and favourite sports.
  childId: z.coerce.number().int().positive().optional(),
});

/** GET /api/activities. `childId` already decides the age, so the two can't be combined. */
export const listActivitiesQuerySchema = activityFiltersSchema.refine(
  (query) => query.childId === undefined || query.age === undefined,
  { path: ['age'], message: 'Use either childId or age, not both' },
);

/** For GET /api/me/club/activities: the club's own activities, optionally one status. */
export const ownActivitiesQuerySchema = paginationQuerySchema.extend({
  approvalStatus: z.enum(ApprovalStatus).optional(),
});

export const activityIdParamsSchema = idParamsSchema;

export type ActivityInput = z.infer<typeof activityBodySchema>;
export type ListActivitiesQuery = z.infer<typeof listActivitiesQuerySchema>;
export type OwnActivitiesQuery = z.infer<typeof ownActivitiesQuerySchema>;
