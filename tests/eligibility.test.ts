import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { app } from '../src/app';
import { prisma } from '../src/db/prisma';
import { createParentToken, createRepresentativeToken } from '../src/services/auth.service';
import { ELIGIBILITY_QUESTIONS } from '../src/services/eligibility.service';
import { as } from './helpers/api';

// Tests for the Jeugdfonds questionnaire (/api/eligibility-questionnaire):
// - only for logged-in parents (401 otherwise)
// - every question answered "yes" means eligible; otherwise the "no" answers are listed
// - every question must be answered with true/false (400)
// - the result includes the funds with their application links
// - nothing is stored: the answers say something about the family's income; only the fact that
//   the questionnaire was finished is counted for the statistics, without answers or parent
//
// The questions are placeholders, so these tests take them from ELIGIBILITY_QUESTIONS instead of
// naming them, and keep passing when the real questions are filled in.

const URL = '/api/eligibility-questionnaire';
const ids = ELIGIBILITY_QUESTIONS.map((question) => question.id);
let parentToken: string;

function answers(no: string[] = []) {
  return Object.fromEntries(ids.map((id) => [id, !no.includes(id)]));
}

beforeEach(async () => {
  await prisma.statisticEvent.deleteMany();
  await prisma.interest.deleteMany();
  await prisma.savedActivity.deleteMany();
  await prisma.childFavouriteSport.deleteMany();
  await prisma.child.deleteMany();
  await prisma.parent.deleteMany();
  await prisma.fund.deleteMany();

  await prisma.fund.create({
    data: {
      name: 'Testfonds',
      description: 'Een fictief fonds voor de tests.',
      applicant: 'CONTACT_PERSON',
      applicationLink: 'https://example.org/testfonds',
    },
  });
  const parent = await prisma.parent.create({
    data: { email: 'ouder@example.com', passwordHash: 'not-used-here' },
  });
  parentToken = createParentToken(parent.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /api/eligibility-questionnaire', () => {
  it('lists the questions', async () => {
    const res = await as(parentToken).get(URL);

    expect(res.status).toBe(200);
    expect(res.body.data.map((q: { id: string }) => q.id)).toEqual(ids);
    expect(res.body.data[0].question).toEqual(expect.any(String));
  });

  it("returns 401 without a token or with a club representative's token", async () => {
    expect((await request(app).get(URL)).status).toBe(401);
    expect((await as(createRepresentativeToken(1)).get(URL)).status).toBe(401);
  });
});

describe('POST /api/eligibility-questionnaire', () => {
  it('is eligible when every answer is yes, with the funds to apply to', async () => {
    const res = await as(parentToken).post(URL).send({ answers: answers() });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ eligible: true, unmetQuestionIds: [] });
    expect(res.body.message).toEqual(expect.any(String));
    expect(res.body.funds).toEqual([
      expect.objectContaining({
        name: 'Testfonds',
        applicationLink: 'https://example.org/testfonds',
      }),
    ]);
  });

  it('is not eligible when an answer is no, and says which', async () => {
    const res = await as(parentToken)
      .post(URL)
      .send({ answers: answers([ids[0]!]) });

    expect(res.body).toMatchObject({ eligible: false, unmetQuestionIds: [ids[0]] });
  });

  it('returns 400 when a question is not answered or not with true/false', async () => {
    const missing = { ...answers() };
    delete missing[ids[0]!];

    for (const body of [{}, { answers: missing }, { answers: { ...answers(), [ids[0]!]: 'ja' } }]) {
      expect((await as(parentToken).post(URL).send(body)).status).toBe(400);
    }
  });

  it('returns 401 without a token', async () => {
    expect((await request(app).post(URL).send({ answers: answers() })).status).toBe(401);
  });

  it('counts the finished questionnaire for the statistics, without the answers or the parent', async () => {
    await as(parentToken)
      .post(URL)
      .send({ answers: answers([ids[0]!]) });

    const events = await prisma.statisticEvent.findMany();
    expect(events).toEqual([
      expect.objectContaining({
        type: 'QUESTIONNAIRE_COMPLETED',
        activityId: null,
        clubId: null,
        sportId: null,
        fundId: null,
        age: null,
        resultCount: null,
      }),
    ]);
  });

  it('counts nothing when the answers are refused', async () => {
    await as(parentToken).post(URL).send({ answers: {} });

    expect(await prisma.statisticEvent.count()).toBe(0);
  });
});
