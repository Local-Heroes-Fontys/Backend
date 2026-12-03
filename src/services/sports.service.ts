import { AppError } from '../errors/AppError';
import type { Sport } from '../generated/prisma/client';
import * as sportsRepository from '../repositories/sports.repository';
import type { SportResponse } from '../types/activities.types';
import type { SportInput } from '../validators/sports.validator';

// The sports that clubs choose for an activity and parents choose as a child's favourites.
// Everyone may read them; only administrators add, rename or remove them (routes/admin.routes.ts).

const NAME_TAKEN = 'A sport with this name already exists';

export async function listSports(): Promise<SportResponse[]> {
  const sports = await sportsRepository.findAllSports();
  return sports.map(toSportResponse);
}

export async function createSport({ name }: SportInput): Promise<SportResponse> {
  const sport = await sportsRepository.createSport(name);
  if (sport === 'name-taken') throw new AppError(409, NAME_TAKEN);
  return toSportResponse(sport);
}

/** A new name is shown at once everywhere the sport is used: activities and children's favourites. */
export async function updateSport(id: number, { name }: SportInput): Promise<SportResponse> {
  const sport = await sportsRepository.updateSport(id, name);
  if (sport === 'not-found') throw sportNotFound();
  if (sport === 'name-taken') throw new AppError(409, NAME_TAKEN);
  return toSportResponse(sport);
}

export async function deleteSport(id: number): Promise<void> {
  const result = await sportsRepository.deleteSport(id);
  if (result === 'not-found') throw sportNotFound();
  if (result === 'in-use') {
    throw new AppError(
      409,
      'This sport is used by activities. Change or delete those activities first.',
    );
  }
}

function sportNotFound() {
  return new AppError(404, 'Sport not found');
}

function toSportResponse(sport: Sport): SportResponse {
  return { id: sport.id, name: sport.name };
}
