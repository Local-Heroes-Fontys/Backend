import { z } from 'zod';

import { parentIdParamsSchema } from './children.validator';

// EN: URL parameters are always text, so z.coerce first turns "5" into 5. The parentId rule comes
// from the children validator, so it is the same everywhere.
// NL: URL-parameters zijn altijd tekst, dus z.coerce maakt eerst van "5" het getal 5. De regel voor
// parentId komt uit de validator van kinderen, zodat die overal gelijk is.
export const childParamsSchema = parentIdParamsSchema.extend({
  childId: z.coerce.number().int().positive(),
});

export const savedActivityParamsSchema = childParamsSchema.extend({
  activityId: z.coerce.number().int().positive(),
});
