// Fills the database with the data the app needs. Safe to run again and again: it only adds what
// is missing and never deletes or overwrites existing rows. Run with `npm run db:seed`.
import { prisma } from '../src/db/prisma';
import { hashPassword } from '../src/services/password.service';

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

// A demo club with one representative, so you can try the write endpoints locally
// (see `npm run token:dev`). Approved, so it looks like a real club. Never created in production.
async function seedDemoClub() {
  const email = 'vertegenwoordiger@demo-club.nl';
  const existing = await prisma.clubRepresentative.findUnique({ where: { email } });
  // Another kind of account already has this email: leave it alone (one email, one account).
  if (!existing && (await prisma.accountEmail.findUnique({ where: { email } }))) return;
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
    return;
  }

  await prisma.sportsClub.create({
    data: {
      name: 'Demo Sportclub Eindhoven',
      description: 'Voorbeeldclub voor lokale ontwikkeling.',
      address: 'Stratumsedijk 1, 5611 NA Eindhoven',
      contactName: 'Demo Vertegenwoordiger',
      contactPhone: '040 123 4567',
      contactEmail: 'info@demo-club.nl',
      approvalStatus: 'APPROVED',
      representatives: {
        create: {
          name: 'Demo Vertegenwoordiger',
          email,
          passwordHash: await hashPassword(DEMO_PASSWORD),
          // One email, one account (account_emails in schema.prisma).
          accountEmail: { create: { email } },
        },
      },
    },
  });
}

// A demo administrator, so you can try the review endpoints locally (see `npm run token:dev`).
// Never created in production: use `npm run admin:create` there, with a real password.
async function seedDemoAdministrator() {
  const email = 'beheerder@localheroes.nl';
  if (await prisma.accountEmail.findUnique({ where: { email } })) return;

  await prisma.administrator.create({
    data: {
      name: 'Demo Beheerder',
      email,
      passwordHash: await hashPassword(DEMO_PASSWORD),
      accountEmail: { create: { email } },
    },
  });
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
    await seedDemoClub();
    await seedDemoAdministrator();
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
