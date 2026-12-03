import { z } from 'zod';

import { idParamsSchema } from './common.validator';

/**
 * Body for POST and PUT /api/admin/sports. Dutch, because parents see the name as-is (e.g.
 * "Voetbal"). The name is unique; the database decides (409).
 */
export const sportBodySchema = z.object({
  name: z.string().trim().min(2).max(100),
});

export const sportIdParamsSchema = idParamsSchema;

export type SportInput = z.infer<typeof sportBodySchema>;
