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

interface DemoActivity {
  /** Looked up by name; skipped when an administrator renamed or removed the sport. */
  sport: string;
  /** Approved activities are visible to parents; a pending one waits for a review. */
  approved: boolean;
  data: Omit<ActivityData, 'sportId'>;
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
  activities: DemoActivity[];
}

// Fictional clubs, each with a representative and several activities, so every screen has
// something to show locally: every sport has activities from age 4 to 18 (so the `childId` filter
// finds something for every child), with free and paid ones, indoor and outdoor. Parents see the
// approved activities, the administrator has a few to review. All representatives log in with
// DEMO_PASSWORD. Never created in production.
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
    activities: [
      {
        sport: 'Voetbal',
        approved: true,
        data: {
          name: 'Voetbaltraining O10',
          description:
            'Wekelijkse voetbaltraining voor kinderen van 8 tot 10 jaar. Ballen zijn er.',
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
      {
        sport: 'Voetbal',
        approved: true,
        data: {
          name: 'Kaboutervoetbal',
          description:
            'Spelletjes met de bal voor de allerkleinsten. Ouders mogen meedoen en er zijn geen wedstrijden.',
          minAge: 4,
          maxAge: 5,
          locationType: 'OUTDOOR',
          location: 'Sportpark Stratum, veld 4',
          schedules: [{ dayOfWeek: 'SATURDAY', startTime: '09:00', endTime: '09:45' }],
          costItems: [{ type: 'Contributie', amount: '7.50', frequency: 'MONTHLY' }],
        },
      },
      {
        sport: 'Voetbal',
        approved: true,
        data: {
          name: 'Voetbaltraining O8',
          description:
            'Eerste kennismaking met echt voetbal: passen, schieten en kleine partijtjes van 4 tegen 4.',
          minAge: 6,
          maxAge: 7,
          locationType: 'OUTDOOR',
          location: 'Sportpark Stratum, veld 3',
          schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '16:00', endTime: '17:00' }],
          costItems: [
            { type: 'Contributie', amount: '12.50', frequency: 'MONTHLY' },
            { type: 'Clubtenue', amount: '25.00', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Voetbal',
        approved: true,
        data: {
          name: 'Voetbaltraining O13',
          description:
            'Training en wedstrijden op zaterdag in de jeugdcompetitie voor kinderen van 11 tot 13 jaar.',
          minAge: 11,
          maxAge: 13,
          locationType: 'OUTDOOR',
          location: 'Sportpark Stratum, veld 1',
          schedules: [
            { dayOfWeek: 'TUESDAY', startTime: '18:00', endTime: '19:15' },
            { dayOfWeek: 'THURSDAY', startTime: '18:00', endTime: '19:15' },
          ],
          costItems: [
            { type: 'Contributie', amount: '18.00', frequency: 'MONTHLY' },
            { type: 'Clubtenue', amount: '25.00', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Voetbal',
        approved: true,
        data: {
          name: 'Jeugdvoetbal O18',
          description:
            'Voetbal voor tieners van 14 tot 18 jaar, met twee trainingen per week en wedstrijden op zaterdag.',
          minAge: 14,
          maxAge: 18,
          locationType: 'OUTDOOR',
          location: 'Sportpark Stratum, veld 1',
          schedules: [
            { dayOfWeek: 'MONDAY', startTime: '19:15', endTime: '20:45' },
            { dayOfWeek: 'THURSDAY', startTime: '19:15', endTime: '20:45' },
          ],
          costItems: [{ type: 'Contributie', amount: '220.00', frequency: 'YEARLY' }],
        },
      },
      {
        sport: 'Voetbal',
        approved: false,
        data: {
          name: 'Zaalvoetbal in de winter',
          description:
            'Van november tot en met februari voetballen we binnen. Gratis voor leden en niet-leden.',
          minAge: 9,
          maxAge: 14,
          locationType: 'INDOOR',
          location: 'Sporthal Stratum',
          schedules: [{ dayOfWeek: 'FRIDAY', startTime: '18:30', endTime: '19:30' }],
          costItems: [],
        },
      },
    ],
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
    activities: [
      {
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
      {
        sport: 'Zwemmen',
        approved: true,
        data: {
          name: 'Watergewenning',
          description:
            'Spelenderwijs wennen aan het water, met een ouder in het bad. Een goede start voor zwemles.',
          minAge: 4,
          maxAge: 5,
          locationType: 'INDOOR',
          location: 'Zwembad De Dolfijn, peuterbad',
          schedules: [{ dayOfWeek: 'SATURDAY', startTime: '10:00', endTime: '10:30' }],
          costItems: [{ type: 'Lesgeld', amount: '30.00', frequency: 'MONTHLY' }],
        },
      },
      {
        sport: 'Zwemmen',
        approved: true,
        data: {
          name: 'Zwemdiploma B en C',
          description:
            'Voor kinderen met diploma A: oefenen voor diploma B en C, met kleding zwemmen en onder water.',
          minAge: 7,
          maxAge: 10,
          locationType: 'INDOOR',
          location: 'Zwembad De Dolfijn, wedstrijdbad',
          schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '15:30', endTime: '16:15' }],
          costItems: [
            { type: 'Lesgeld', amount: '42.50', frequency: 'MONTHLY' },
            { type: 'Diploma-examen', amount: '12.00', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Zwemmen',
        approved: true,
        data: {
          name: 'Wedstrijdzwemmen jeugd',
          description:
            'Trainen op techniek en conditie, met een paar keer per jaar een wedstrijd tegen andere clubs.',
          minAge: 10,
          maxAge: 14,
          locationType: 'INDOOR',
          location: 'Zwembad De Dolfijn, wedstrijdbad',
          schedules: [
            { dayOfWeek: 'TUESDAY', startTime: '17:30', endTime: '18:30' },
            { dayOfWeek: 'FRIDAY', startTime: '17:30', endTime: '18:30' },
          ],
          costItems: [
            { type: 'Contributie', amount: '195.00', frequency: 'YEARLY' },
            { type: 'Wedstrijdlicentie', amount: '25.00', frequency: 'YEARLY' },
          ],
        },
      },
      {
        sport: 'Zwemmen',
        approved: true,
        data: {
          name: 'Reddend zwemmen',
          description:
            'Leren hoe je jezelf en een ander in het water helpt. Afsluiten met een officieel brevet.',
          minAge: 12,
          maxAge: 18,
          locationType: 'INDOOR',
          location: 'Zwembad De Dolfijn, wedstrijdbad',
          schedules: [{ dayOfWeek: 'THURSDAY', startTime: '19:00', endTime: '20:00' }],
          costItems: [
            { type: 'Contributie', amount: '16.00', frequency: 'MONTHLY' },
            { type: 'Brevet', amount: '17.50', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Zwemmen',
        approved: true,
        data: {
          name: 'Buitenzwemmen in de zomer',
          description:
            'In juni en juli zwemmen we in de buitenlucht. Gratis voor iedereen met minimaal diploma B.',
          minAge: 8,
          maxAge: 16,
          locationType: 'OUTDOOR',
          location: 'Openluchtbad De Tongelreep',
          schedules: [{ dayOfWeek: 'SUNDAY', startTime: '10:00', endTime: '11:00' }],
          costItems: [],
        },
      },
    ],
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
    activities: [
      {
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
      {
        sport: 'Judo',
        approved: true,
        data: {
          name: 'Kleuterjudo',
          description:
            'Stoeien, rollen en bewegen op de mat. Leert kleuters spelenderwijs hun kracht te doseren.',
          minAge: 4,
          maxAge: 5,
          locationType: 'INDOOR',
          location: 'Sporthal Woensel, dojo',
          schedules: [{ dayOfWeek: 'SATURDAY', startTime: '09:00', endTime: '09:45' }],
          costItems: [{ type: 'Contributie', amount: '9.00', frequency: 'MONTHLY' }],
        },
      },
      {
        sport: 'Judo',
        approved: true,
        data: {
          name: 'Judo basis',
          description:
            'De eerste judotechnieken en de gele band. Voor kinderen die net beginnen of al een jaar judoën.',
          minAge: 6,
          maxAge: 9,
          locationType: 'INDOOR',
          location: 'Sporthal Woensel, dojo',
          schedules: [{ dayOfWeek: 'TUESDAY', startTime: '16:30', endTime: '17:30' }],
          costItems: [
            { type: 'Contributie', amount: '11.00', frequency: 'MONTHLY' },
            { type: 'Judopak', amount: '29.95', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Judo',
        approved: true,
        data: {
          name: 'Judo jeugd',
          description:
            'Verder met judo voor kinderen van 10 tot 13 jaar: nieuwe worpen, houdgrepen en bandexamens.',
          minAge: 10,
          maxAge: 13,
          locationType: 'INDOOR',
          location: 'Sporthal Woensel, dojo',
          schedules: [
            { dayOfWeek: 'TUESDAY', startTime: '17:30', endTime: '18:30' },
            { dayOfWeek: 'FRIDAY', startTime: '17:00', endTime: '18:00' },
          ],
          costItems: [
            { type: 'Contributie', amount: '150.00', frequency: 'YEARLY' },
            { type: 'Bandexamen', amount: '10.00', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Judo',
        approved: true,
        data: {
          name: 'Judo tieners en wedstrijdgroep',
          description:
            'Judo voor tieners van 14 tot 18 jaar. Wie wil, doet mee aan toernooien in de regio.',
          minAge: 14,
          maxAge: 18,
          locationType: 'INDOOR',
          location: 'Sporthal Woensel, dojo',
          schedules: [
            { dayOfWeek: 'MONDAY', startTime: '19:00', endTime: '20:30' },
            { dayOfWeek: 'WEDNESDAY', startTime: '19:00', endTime: '20:30' },
          ],
          costItems: [
            { type: 'Contributie', amount: '180.00', frequency: 'YEARLY' },
            { type: 'Judobond-lidmaatschap', amount: '32.50', frequency: 'YEARLY' },
          ],
        },
      },
    ],
  },
  {
    representative: { name: 'Demo Tennisleraar', email: 'vertegenwoordiger@demo-tennisclub.nl' },
    club: {
      name: 'Demo Tennisclub De Smash',
      description: 'Voorbeeldtennisclub voor lokale ontwikkeling.',
      address: 'Tennislaan 12, 5641 AC Eindhoven',
      contactPhone: '040 123 4570',
      contactEmail: 'info@demo-tennisclub.nl',
    },
    activities: [
      {
        sport: 'Tennis',
        approved: true,
        data: {
          name: 'Tenniskids rood',
          description:
            'Tennis op een klein veld met zachte ballen, zodat de jongsten meteen kunnen spelen. Rackets zijn er.',
          minAge: 4,
          maxAge: 7,
          locationType: 'OUTDOOR',
          location: 'Tennispark De Smash, baan 7',
          schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '14:00', endTime: '14:45' }],
          costItems: [{ type: 'Lesgeld', amount: '85.00', frequency: 'YEARLY' }],
        },
      },
      {
        sport: 'Tennis',
        approved: true,
        data: {
          name: 'Tenniskids oranje en groen',
          description:
            'Op een groter veld werken aan forehand, backhand en opslag, en de eerste toernooitjes spelen.',
          minAge: 8,
          maxAge: 11,
          locationType: 'OUTDOOR',
          location: 'Tennispark De Smash, baan 5 en 6',
          schedules: [{ dayOfWeek: 'WEDNESDAY', startTime: '15:00', endTime: '16:00' }],
          costItems: [
            { type: 'Contributie', amount: '95.00', frequency: 'YEARLY' },
            { type: 'Lesgeld', amount: '22.50', frequency: 'MONTHLY' },
            { type: 'Tennisracket', amount: '39.95', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Tennis',
        approved: true,
        data: {
          name: 'Jeugdtennis 12-18',
          description:
            'Tennisles in groepjes van vier op het hele veld, en meespelen in de jeugdcompetitie.',
          minAge: 12,
          maxAge: 18,
          locationType: 'OUTDOOR',
          location: 'Tennispark De Smash',
          schedules: [
            { dayOfWeek: 'MONDAY', startTime: '18:00', endTime: '19:00' },
            { dayOfWeek: 'SATURDAY', startTime: '11:00', endTime: '12:00' },
          ],
          costItems: [
            { type: 'Contributie', amount: '140.00', frequency: 'YEARLY' },
            { type: 'Lesgeld', amount: '25.00', frequency: 'MONTHLY' },
          ],
        },
      },
      {
        sport: 'Tennis',
        approved: false,
        data: {
          name: 'Wintertennis in de hal',
          description:
            'In de wintermaanden gaat de les door in de tennishal. Voor kinderen die al op oranje of groen spelen.',
          minAge: 8,
          maxAge: 14,
          locationType: 'INDOOR',
          location: 'Tennishal Eindhoven-Noord',
          schedules: [{ dayOfWeek: 'SUNDAY', startTime: '10:00', endTime: '11:00' }],
          costItems: [{ type: 'Hallengeld', amount: '60.00', frequency: 'ONE_TIME' }],
        },
      },
    ],
  },
  {
    representative: {
      name: 'Demo Basketbalcoach',
      email: 'vertegenwoordiger@demo-basketbal.nl',
    },
    club: {
      name: 'Demo Basketbalvereniging Eindhoven',
      description: 'Voorbeeldbasketbalclub voor lokale ontwikkeling.',
      address: 'Sporthal Tongelre, 5642 BB Eindhoven',
      contactPhone: '040 123 4571',
      contactEmail: 'info@demo-basketbal.nl',
    },
    activities: [
      {
        sport: 'Basketbal',
        approved: true,
        data: {
          name: 'Kleuterbasketbal',
          description:
            'Gooien, vangen en stuiteren met een kleine bal en een lage basket. De eerste maand is gratis.',
          minAge: 4,
          maxAge: 6,
          locationType: 'INDOOR',
          location: 'Sporthal Tongelre, zaal 2',
          schedules: [{ dayOfWeek: 'SATURDAY', startTime: '10:00', endTime: '10:45' }],
          costItems: [{ type: 'Contributie', amount: '8.50', frequency: 'MONTHLY' }],
        },
      },
      {
        sport: 'Basketbal',
        approved: true,
        data: {
          name: 'Basketbal U10',
          description:
            'Basketbal leren voor kinderen van 7 tot 9 jaar: dribbelen, passen en scoren, met af en toe een wedstrijd.',
          minAge: 7,
          maxAge: 9,
          locationType: 'INDOOR',
          location: 'Sporthal Tongelre, zaal 1',
          schedules: [
            { dayOfWeek: 'MONDAY', startTime: '17:00', endTime: '18:00' },
            { dayOfWeek: 'SATURDAY', startTime: '11:00', endTime: '12:00' },
          ],
          costItems: [
            { type: 'Contributie', amount: '14.00', frequency: 'MONTHLY' },
            { type: 'Wedstrijdshirt', amount: '20.00', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Basketbal',
        approved: true,
        data: {
          name: 'Basketbal U14',
          description:
            'Training en wedstrijden in de regiocompetitie voor kinderen van 10 tot 13 jaar.',
          minAge: 10,
          maxAge: 13,
          locationType: 'INDOOR',
          location: 'Sporthal Tongelre, zaal 1',
          schedules: [
            { dayOfWeek: 'MONDAY', startTime: '18:00', endTime: '19:30' },
            { dayOfWeek: 'THURSDAY', startTime: '18:00', endTime: '19:30' },
          ],
          costItems: [
            { type: 'Contributie', amount: '210.00', frequency: 'YEARLY' },
            { type: 'Wedstrijdshirt', amount: '20.00', frequency: 'ONE_TIME' },
          ],
        },
      },
      {
        sport: 'Basketbal',
        approved: true,
        data: {
          name: 'Basketbal U18',
          description:
            'Basketbal voor tieners van 14 tot 18 jaar, op competitieniveau of gewoon voor de lol.',
          minAge: 14,
          maxAge: 18,
          locationType: 'INDOOR',
          location: 'Sporthal Tongelre, zaal 1',
          schedules: [
            { dayOfWeek: 'TUESDAY', startTime: '19:30', endTime: '21:00' },
            { dayOfWeek: 'THURSDAY', startTime: '19:30', endTime: '21:00' },
          ],
          costItems: [
            { type: 'Contributie', amount: '240.00', frequency: 'YEARLY' },
            { type: 'Bondscontributie', amount: '28.00', frequency: 'YEARLY' },
          ],
        },
      },
      {
        sport: 'Basketbal',
        approved: true,
        data: {
          name: 'Streetbasketbal 3x3',
          description:
            'Vrij basketballen op het buitenveld met een trainer erbij. Gratis, je hoeft geen lid te zijn.',
          minAge: 11,
          maxAge: 18,
          locationType: 'OUTDOOR',
          location: 'Playground Tongelre',
          schedules: [{ dayOfWeek: 'FRIDAY', startTime: '16:00', endTime: '17:30' }],
          costItems: [],
        },
      },
    ],
  },
];

async function seedDemoClubs(administratorId: number | null) {
  for (const demo of DEMO_CLUBS) {
    const clubId = await seedDemoClub(demo);
    if (clubId === null) continue;
    for (const activity of demo.activities) {
      await seedDemoActivity(clubId, activity, administratorId);
    }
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

// Only when the club has no activity with this name yet (in any version): running the seed again
// never adds it twice, and a demo club from an older seed gets the activities added since. An
// activity the club renamed comes back under its demo name; that is fine for demo data. Goes
// through the activities repository, so the activity gets its version exactly like one the club
// creates and the administrator approves.
async function seedDemoActivity(
  clubId: number,
  { sport, approved, data }: DemoActivity,
  administratorId: number | null,
) {
  const existing = await prisma.activityVersion.findFirst({
    where: { name: data.name, activity: { clubId } },
  });
  if (existing) return;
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
