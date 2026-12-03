import { z } from 'zod';

import { ELIGIBILITY_QUESTIONS } from '../services/eligibility.service';

type QuestionId = (typeof ELIGIBILITY_QUESTIONS)[number]['id'];

// Built from the question list, so a changed question needs no change here. Every question must be
// answered with true or false; unknown keys are removed.
const answersShape = Object.fromEntries(
  ELIGIBILITY_QUESTIONS.map(({ id }) => [id, z.boolean()]),
) as Record<QuestionId, z.ZodBoolean>;

/** Body for POST /api/eligibility-questionnaire: `{ "answers": { "<question id>": true } }`. */
export const eligibilityBodySchema = z.object({
  answers: z.object(answersShape),
});

export type EligibilityAnswers = z.infer<typeof eligibilityBodySchema>['answers'];
