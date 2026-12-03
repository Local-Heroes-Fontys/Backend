import { z } from 'zod';

import { FundApplicant } from '../generated/prisma/enums';
import { idParamsSchema } from './common.validator';

// Only http(s) links: parents click this link, so `javascript:` or other schemes are refused.
const applicationLinkSchema = z
  .url({ protocol: /^https?$/, message: 'Use a web address starting with https://' })
  .max(255);

/**
 * Body for POST and PUT /api/admin/funds. PUT replaces the whole fund, so both use the same schema.
 * Texts are Dutch, because parents see them as-is.
 */
export const fundBodySchema = z.object({
  name: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(5000),
  applicant: z.enum(FundApplicant),
  applicationLink: z.string().trim().pipe(applicationLinkSchema),
});

export const fundIdParamsSchema = idParamsSchema;

export type FundInput = z.infer<typeof fundBodySchema>;
