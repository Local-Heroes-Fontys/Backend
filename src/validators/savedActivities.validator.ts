import { z } from 'zod';

// EN: URL parameters are always text, so z.coerce first turns "5" into 5. The parent is not in the
// URL: it comes from the token (see requireParent).
// NL: URL-parameters zijn altijd tekst, dus z.coerce maakt eerst van "5" het getal 5. De ouder staat
// niet in de URL: die komt uit het token (zie requireParent).
export const childParamsSchema = z.object({
  childId: z.coerce.number().int().positive(),
});

export const savedActivityParamsSchema = childParamsSchema.extend({
  activityId: z.coerce.number().int().positive(),
});
