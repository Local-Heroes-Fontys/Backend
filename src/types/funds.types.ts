import type { FundApplicant } from '../generated/prisma/enums';

/** What the repository needs to save a fund. */
export interface FundData {
  name: string;
  description: string;
  applicant: FundApplicant;
  applicationLink: string;
}

/** A fund as sent to the client. */
export interface FundResponse extends FundData {
  id: number;
}
