import { AppError } from '../errors/AppError';
import type { Fund } from '../generated/prisma/client';
import * as fundsRepository from '../repositories/funds.repository';
import type { FundResponse } from '../types/funds.types';
import type { FundInput } from '../validators/funds.validator';

// Funds help families pay for sport when the costs are a barrier. Everyone may read them; only
// administrators add, change or remove them (see routes/admin.routes.ts).

const NAME_TAKEN = 'A fund with this name already exists';

export async function listFunds(): Promise<FundResponse[]> {
  const funds = await fundsRepository.findAllFunds();
  return funds.map(toFundResponse);
}

export async function getFund(id: number): Promise<FundResponse> {
  const fund = await fundsRepository.findFundById(id);
  if (!fund) throw fundNotFound();
  return toFundResponse(fund);
}

export async function createFund(input: FundInput): Promise<FundResponse> {
  const fund = await fundsRepository.createFund(input);
  if (fund === 'name-taken') throw new AppError(409, NAME_TAKEN);
  return toFundResponse(fund);
}

export async function updateFund(id: number, input: FundInput): Promise<FundResponse> {
  const fund = await fundsRepository.updateFund(id, input);
  if (fund === 'not-found') throw fundNotFound();
  if (fund === 'name-taken') throw new AppError(409, NAME_TAKEN);
  return toFundResponse(fund);
}

export async function deleteFund(id: number): Promise<void> {
  if (!(await fundsRepository.deleteFund(id))) throw fundNotFound();
}

function fundNotFound() {
  return new AppError(404, 'Fund not found');
}

function toFundResponse(fund: Fund): FundResponse {
  return {
    id: fund.id,
    name: fund.name,
    description: fund.description,
    applicant: fund.applicant,
    applicationLink: fund.applicationLink,
  };
}
