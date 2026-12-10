// Fills the database with the data the app needs. Safe to run again and again: it only adds what
// is missing and never deletes or overwrites existing rows. Run with `npm run db:seed`.
import { prisma } from '../src/db/prisma';
import * as activitiesRepository from '../src/repositories/activities.repository';
import { hashPassword } from '../src/services/password.service';
import type { ActivityData } from '../src/types/activities.types';

// The starting list of sports. Dutch, because these names are shown to parents as-is.
const SPORTS = ['Voetbal', 'Zwemmen', 'Tennis', 'Basketbal', 'Judo'];

// The password of the demo accounts below. Only for local development: they are never created in
// production.
const DEMO_PASSWORD = 'demo-wachtwoord';

// Only into an empty table: after that, administrators manage the sports (/api/admin/sports), and
// running the seed again must not bring back a sport they renamed or removed.
async function seedSports() {
  if ((await prisma.sport.count()) > 0) return;
  await prisma.sport.createMany({ data: SPORTS.map((name) => ({ name })) });
}

// A demo administrator, so you can try the review endpoints locally (see `npm run token:dev`).
// Never created in production: use `npm run admin:create` there, with a real password. Returns
// its id, or null when another kind of account has the email (one email, one account).
async function seedDemoAdministrator(): Promise<number | null> {
  const email = 'beheerder@localheroes.nl';
  const existing = await prisma.administrator.findUnique({ where: { email } });
  if (existing) return existing.id;
  if (await prisma.accountEmail.findUnique({ where: { email } })) return null;

  const administrator = await prisma.administrator.create({
    data: {
      name: 'Demo Beheerder',
      email,
      passwordHash: await hashPassword(DEMO_PASSWORD),
      accountEmail: { create: { email } },
    },
  });
  return administrator.id;
}

interface DemoClub {
  representative: { name: string; email: string };
  club: {
    name: string;
    description: string;
    address: string;
    contactPhone: string;
    contactEmail: string;
  };
  activity: {
    /** Looked up by name; skipped when an administrator renamed or removed the sport. */
    sport: string;
    /** Approved activities are visible to parents; a pending one waits for a review. */
    approved: boolean;
    data: Omit<ActivityData, 'sportId'>;
  };
}

// Fictional clubs, each with a representative and one activity, so every screen has something to
// show locally: parents see the approved activities, the administrator has one to review. All
// representatives log in with DEMO_PASSWORD. Never created in production.
const DEMO_CLUBS: DemoClub[] = [
  {
    representative: { name: 'Demo Vertegenwoordiger', email: 'vertegenwoordiger@demo-club.nl' },
    club: {
      name: 'Demo Sportclub Eindhoven',
      description: 'Voorbeeldclub voor lokale ontwikkeling.',
      address: 'Stratumsedijk 1, 5611 NA Eindhoven',
      contactPhone: '040 123 4567',
      contactEmail: 'info@demo-club.nl',
    },
    activity: {
      sport: 'Voetbal',
      approved: true,
      data: {
        name: 'Voetbaltraining O10',
        description: 'Wekelijkse voetbaltraining voor kinderen van 8 tot 10 jaar. Ballen zijn er.',
        minAge: 8,
        maxAge: 10,
        locationType: 'OUTDOOR',
        location: 'Sportpark Stratum, veld 2',
        schedules: [
          { dayOfWeek: 'WEDNESDAY', startTime: '17:00', endTime: '18:15' },
          { dayOfWeek: 'SATURDAY', startTime: '09:30', endTime: '10:45' },
        ],
        costItems: [
          { type: 'Contributie', amount: '15.50', frequency: 'MONTHLY' },
          { type: 'Voetbalschoenen', amount: '35.00', frequency: 'ONE_TIME' },
        ],
      },
    },
  },
  {
    representative: { name: 'Demo Zwemtrainer', email: 'vertegenwoordiger@demo-zwemclub.nl' },
    club: {
      name: 'Demo Zwemvereniging De Dolfijn',
      description: 'Voorbeeldzwemclub voor lokale ontwikkeling.',
      address: 'Zwembadweg 5, 5611 AB Eindhoven',
      contactPhone: '040 123 4568',
      contactEmail: 'info@demo-zwemclub.nl',
    },
    activity: {
      sport: 'Zwemmen',
      approved: true,
      data: {
        name: 'Zwemles voor beginners',
        description: 'Leren zwemmen in kleine groepjes, op weg naar zwemdiploma A.',
        minAge: 5,
        maxAge: 8,
        locationType: 'INDOOR',
        location: 'Zwembad De Dolfijn, instructiebad',
        schedules: [{ dayOfWeek: 'MONDAY', startTime: '16:00', endTime: '16:45' }],
        costItems: [{ type: 'Lesgeld', amount: '45.00', frequency: 'MONTHLY' }],
      },
    },
  },
  {
    representative: { name: 'Demo Judoleraar', email: 'vertegenwoordiger@demo-judoschool.nl' },
    club: {
      name: 'Demo Judoschool Eindhoven',
      description: 'Voorbeeldjudoschool voor lokale ontwikkeling.',
      address: 'Sporthal Woensel, 5625 AA Eindhoven',
      contactPhone: '040 123 4569',
      contactEmail: 'info@demo-judoschool.nl',
    },
    activity: {
      sport: 'Judo',
      approved: false,
      data: {
        name: 'Judo voor kinderen',
        description: 'Spelenderwijs judo leren: vallen, rollen en samen sporten.',
        minAge: 6,
        maxAge: 12,
        locationType: 'INDOOR',
        location: 'Sporthal Woensel, dojo',
        schedules: [{ dayOfWeek: 'THURSDAY', startTime: '18:00', endTime: '19:00' }],
        costItems: [
          { type: 'Contributie', amount: '120.00', frequency: 'YEARLY' },
          { type: 'Judopak', amount: '29.95', frequency: 'ONE_TIME' },
        ],
      },
    },
  },
];

async function seedDemoClubs(administratorId: number | null) {
  for (const demo of DEMO_CLUBS) {
    const clubId = await seedDemoClub(demo);
    if (clubId !== null) await seedDemoActivity(clubId, demo.activity, administratorId);
  }
}

// An approved club with one representative. Returns the club's id, or null when another kind of
// account has the representative's email (one email, one account).
async function seedDemoClub({ representative, club }: DemoClub): Promise<number | null> {
  const { email } = representative;
  const existing = await prisma.clubRepresentative.findUnique({ where: { email } });
  if (!existing && (await prisma.accountEmail.findUnique({ where: { email } }))) return null;
  if (existing) {
    // A demo club from before passwords existed got an empty hash from the migration
    // *_complete_clubs_and_representatives, so nobody could log in with it. The one exception to
    // "never overwrite": give the demo account its demo password back.
    if (!existing.passwordHash) {
      await prisma.clubRepresentative.update({
        where: { email },
        data: { passwordHash: await hashPassword(DEMO_PASSWORD), mustChangePassword: false },
      });
    }
    return existing.clubId;
  }

  const created = await prisma.sportsClub.create({
    data: {
      ...club,
      contactName: representative.name,
      approvalStatus: 'APPROVED',
      representatives: {
        create: {
          ...representative,
          passwordHash: await hashPassword(DEMO_PASSWORD),
          // One email, one account (account_emails in schema.prisma).
          accountEmail: { create: { email } },
        },
      },
    },
  });
  return created.id;
}

// Only for a club without any activity: running the seed again never adds a second one, and a demo
// club from before this seed had activities gets one too. Goes through the activities repository,
// so the activity gets its version exactly like one the club creates and the administrator
// approves.
async function seedDemoActivity(
  clubId: number,
  { sport, approved, data }: DemoClub['activity'],
  administratorId: number | null,
) {
  if ((await prisma.activity.count({ where: { clubId } })) > 0) return;
  const found = await prisma.sport.findUnique({ where: { name: sport } });
  if (!found) return;

  const activity = await activitiesRepository.createActivity(clubId, {
    ...data,
    sportId: found.id,
  });
  if (approved && administratorId !== null) {
    await activitiesRepository.reviewActivity(
      activity.id,
      { approvalStatus: 'APPROVED', reviewNote: null, updatedAt: activity.updatedAt },
      administratorId,
    );
  }
}

// Fictional funds, so the frontend has something to show locally. Never created in production:
// administrators enter the real funds through /api/admin/funds.
const DEMO_FUNDS = [
  {
    name: 'Voorbeeld Sportfonds Jeugd',
    description:
      'Betaalt de contributie en sportkleding voor kinderen uit gezinnen met een laag inkomen. ' +
      'Een leerkracht of hulpverlener vraagt het aan.',
    applicant: 'CONTACT_PERSON',
    applicationLink: 'https://example.org/sportfonds-jeugd',
  },
  {
    name: 'Voorbeeld Gemeentelijke Bijdrage',
    description:
      'Een jaarlijkse bijdrage voor sport en cultuur. Ouders vragen het zelf aan met DigiD.',
    applicant: 'PARENT_DIGID',
    applicationLink: 'https://example.org/bijdrage',
  },
] as const;

async function seedDemoFunds() {
  for (const fund of DEMO_FUNDS) {
    await prisma.fund.upsert({ where: { name: fund.name }, update: {}, create: fund });
  }
}

async function main() {
  await seedSports();
  if (process.env.NODE_ENV !== 'production') {
    // The administrator first: the demo activities that are approved need one.
    const administratorId = await seedDemoAdministrator();
    await seedDemoClubs(administratorId);
    await seedDemoFunds();
  }
  console.log('Seed finished');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
