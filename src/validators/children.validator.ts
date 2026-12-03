import { z } from 'zod';

import { idParamsSchema } from './common.validator';

// A child is 18 or younger. Without the day of birth we can't be more precise than the month.
const MAX_AGE = 18;

/**
 * The fields a parent fills in for a child. Unknown fields (such as `parentId`) are removed: the
 * parent may never be chosen through the input. PUT replaces everything, also the favourite sports.
 */
export const childBodySchema = z
  .object({
    // Missing, null, "" and "   " all become null, so "not shared" is always stored the same way.
    name: z
      .string()
      .trim()
      .max(100)
      .nullish()
      .transform((name) => name || null),
    birthYear: z
      .number()
      .int()
      // Functions instead of .min() and .max(), so the limits move along when a new year starts.
      .refine((year) => year <= new Date().getFullYear(), 'Birth year cannot be in the future')
      .refine(
        (year) => year >= new Date().getFullYear() - MAX_AGE,
        `A child can be at most ${MAX_AGE} years old`,
      ),
    // 1 = January. Only the month, never the day: enough to work out the age.
    birthMonth: z.number().int().min(1).max(12),
    // Optional: without favourites the activity list for this child shows every sport.
    favouriteSportIds: z
      .array(z.number().int().positive())
      .max(10)
      .default([])
      // The same sport twice is the same preference, so it is stored once.
      .transform((ids) => [...new Set(ids)]),
  })
  .refine(
    ({ birthYear, birthMonth }) => {
      const now = new Date();
      return birthYear < now.getFullYear() || birthMonth <= now.getMonth() + 1;
    },
    { path: ['birthMonth'], message: 'Birth month cannot be in the future' },
  );

// The parent is never in the URL: it comes from the token (see requireParent).
export const childIdParamsSchema = idParamsSchema;

export type ChildInput = z.infer<typeof childBodySchema>;
