// Prints a login token for a parent, a club representative or an administrator, without their
// password. A shortcut for trying the API locally; the real way is POST /api/auth/<role>/login.
// Development only.
// Usage: npm run token:dev -- vertegenwoordiger@demo-club.nl
//        npm run token:dev -- beheerder@localheroes.nl
//        npm run token:dev -- ouder@example.com
import { env } from '../src/config/env';
import { prisma } from '../src/db/prisma';
import * as authService from '../src/services/auth.service';

async function main() {
  if (env.NODE_ENV === 'production') {
    throw new Error('token:dev may not be used in production');
  }
  const email = process.argv[2];
  if (!email) {
    throw new Error('Usage: npm run token:dev -- <parent, representative or administrator email>');
  }

  const representative = await prisma.clubRepresentative.findUnique({ where: { email } });
  if (representative) {
    console.log(authService.createRepresentativeToken(representative.id));
    return;
  }
  const administrator = await prisma.administrator.findUnique({ where: { email } });
  if (administrator) {
    console.log(authService.createAdministratorToken(administrator.id));
    return;
  }
  const parent = await prisma.parent.findUnique({ where: { email } });
  if (parent) {
    console.log(authService.createParentToken(parent.id));
    return;
  }
  throw new Error(
    `No parent, representative or administrator with email ${email}. Did you run npm run db:seed?`,
  );
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
