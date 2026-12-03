import type { FundResponse } from './funds.types';

/** One yes/no question of the Jeugdfonds questionnaire, as shown to the parent. */
export interface EligibilityQuestion {
  /** The key to use in `answers` when submitting. */
  id: string;
  /** Dutch, shown as-is. */
  question: string;
}

/** The result. Nothing of it (and nothing of the answers) is stored. */
export interface EligibilityResult {
  eligible: boolean;
  /** The ids of the questions answered "no" that are needed for Jeugdfonds. Empty when eligible. */
  unmetQuestionIds: string[];
  /** Dutch text for the parent: the result and how to apply. */
  message: string;
  /** The funds with their application links, so the parent can apply right away. */
  funds: FundResponse[];
}
