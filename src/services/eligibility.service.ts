import type { EligibilityQuestion, EligibilityResult } from '../types/eligibility.types';
import type { EligibilityAnswers } from '../validators/eligibility.validator';
import { listFunds } from './funds.service';
import { recordQuestionnaireCompleted } from './statisticEvents.service';

// The Jeugdfonds Sport & Cultuur eligibility questionnaire (BPMN v3, process 1). It only gives a
// first indication; Jeugdfonds decides on the application itself.
//
// Privacy: the answers say something about a family's income, so they are never stored or logged.
// The result is worked out and sent back. Only the fact that someone finished the questionnaire is
// counted, for the administrators' statistics (F3), without the answers, the result or who it was.
//
// PLACEHOLDER: these questions and the rule "every answer must be yes" are an example until the
// real Jeugdfonds criteria are known. Change them here (and the validator follows automatically).
export const ELIGIBILITY_QUESTIONS = [
  { id: 'livesInEindhoven', question: 'Woont uw gezin in de gemeente Eindhoven?' },
  { id: 'childAgeInRange', question: 'Is uw kind tussen 4 en 18 jaar oud?' },
  {
    id: 'lowIncome',
    question:
      'Heeft uw gezin een laag inkomen, bijvoorbeeld een bijstandsuitkering of een inkomen tot ' +
      '130% van het sociaal minimum?',
  },
] as const satisfies readonly EligibilityQuestion[];

const ELIGIBLE_MESSAGE =
  'Uw kind komt waarschijnlijk in aanmerking voor Jeugdfonds Sport & Cultuur. Een intermediair ' +
  '(bijvoorbeeld de leerkracht, het wijkteam of een hulpverlener) vraagt de bijdrage voor u aan. ' +
  'Jeugdfonds betaalt de contributie daarna rechtstreeks aan de club.';

const NOT_ELIGIBLE_MESSAGE =
  'Uw kind komt waarschijnlijk niet in aanmerking voor Jeugdfonds Sport & Cultuur. Bekijk de ' +
  'andere regelingen hieronder: misschien kunnen die helpen.';

export function listQuestions(): EligibilityQuestion[] {
  return ELIGIBILITY_QUESTIONS.map(({ id, question }) => ({ id, question }));
}

export async function checkEligibility(answers: EligibilityAnswers): Promise<EligibilityResult> {
  const unmetQuestionIds = ELIGIBILITY_QUESTIONS.filter(({ id }) => !answers[id]).map(
    ({ id }) => id,
  );
  const eligible = unmetQuestionIds.length === 0;
  await recordQuestionnaireCompleted();
  return {
    eligible,
    unmetQuestionIds,
    message: eligible ? ELIGIBLE_MESSAGE : NOT_ELIGIBLE_MESSAGE,
    funds: await listFunds(),
  };
}
