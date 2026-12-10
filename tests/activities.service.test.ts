import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as activitiesRepository from '../src/repositories/activities.repository';
import * as sportsRepository from '../src/repositories/sports.repository';
import * as activitiesService from '../src/services/activities.service';

// Unit tests for the business rules in the service. The repositories are replaced by mocks, so
// these tests are fast and check only the decisions the service makes, not the database.
vi.mock('../src/repositories/activities.repository');
vi.mock('../src/repositories/sports.repository');

const representative = { id: 1, clubId: 10 };

const input = {
  name: 'Judoles',
  description: 'Judo voor beginners.',
  sportId: 5,
  minAge: 6,
  maxAge: 9,
  locationType: 'INDOOR' as const,
  location: 'Sporthal Woensel',
  schedules: [{ dayOfWeek: 'MONDAY' as const, startTime: '18:00', endTime: '19:00' }],
  costItems: [],
};

// The smallest record the repository could return (an activity with its newest version); only the
// fields the tests need matter.
const record = {
  id: 3,
  clubId: 10,
  versions: [
    {
      ...input,
      id: 7,
      sport: { id: 5, name: 'Judo' },
      approvalStatus: 'PENDING',
      reviewNote: null,
    },
  ],
  club: {
    id: 10,
    name: 'Club',
    address: 'Straat 1',
    contactName: 'Contact',
    contactPhone: '040 123 4567',
    contactEmail: 'a@b.nl',
  },
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
} as unknown as activitiesRepository.ActivityWithRelations;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(sportsRepository.findSportById).mockResolvedValue({ id: 5, name: 'Judo' });
});

describe('createActivity', () => {
  it("saves the activity under the representative's club", async () => {
    vi.mocked(activitiesRepository.createActivity).mockResolvedValue(record);

    await activitiesService.createActivity(input, representative);

    expect(activitiesRepository.createActivity).toHaveBeenCalledWith(10, input);
  });

  it('refuses an unknown sport without saving anything', async () => {
    vi.mocked(sportsRepository.findSportById).mockResolvedValue(null);

    await expect(activitiesService.createActivity(input, representative)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(activitiesRepository.createActivity).not.toHaveBeenCalled();
  });
});

describe('updateActivity and deleteActivity', () => {
  it('only updates when the id AND the club match', async () => {
    vi.mocked(activitiesRepository.updateOwnActivity).mockResolvedValue(record);

    await activitiesService.updateActivity(3, input, representative);

    expect(activitiesRepository.updateOwnActivity).toHaveBeenCalledWith(3, 10, input);
  });

  it('returns 403 when nothing matched but the activity exists (another club)', async () => {
    vi.mocked(activitiesRepository.deleteOwnActivity).mockResolvedValue(false);
    vi.mocked(activitiesRepository.findActivityById).mockResolvedValue(record);

    await expect(activitiesService.deleteActivity(3, representative)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('returns 404 when nothing matched and the activity does not exist', async () => {
    vi.mocked(activitiesRepository.updateOwnActivity).mockResolvedValue(null);
    vi.mocked(activitiesRepository.findActivityById).mockResolvedValue(null);

    await expect(activitiesService.updateActivity(3, input, representative)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('reviewActivity', () => {
  const administrator = { id: 2 };
  const decision = {
    approvalStatus: 'APPROVED' as const,
    reviewNote: null,
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  it('passes the updatedAt the administrator saw to the repository', async () => {
    vi.mocked(activitiesRepository.reviewActivity).mockResolvedValue(record);

    await activitiesService.reviewActivity(3, decision, administrator);

    expect(activitiesRepository.reviewActivity).toHaveBeenCalledWith(3, decision, 2);
  });

  it('returns 409 when the activity changed since the administrator opened it', async () => {
    vi.mocked(activitiesRepository.reviewActivity).mockResolvedValue('changed');

    await expect(
      activitiesService.reviewActivity(3, decision, administrator),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('returns 404 when the activity does not exist', async () => {
    vi.mocked(activitiesRepository.reviewActivity).mockResolvedValue('not-found');

    await expect(
      activitiesService.reviewActivity(3, decision, administrator),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
