// Prints a login token for a club representative or an administrator, so you can try the protected
// endpoints before the real login endpoints exist. Development only.
// Usage: npm run token:dev -- vertegenwoordiger@demo-club.nl
//        npm run token:dev -- beheerder@localheroes.nl
import { env } from '../src/config/env';
import { prisma } from '../src/db/prisma';
import * as authService from '../src/services/auth.service';

async function main() {
  if (env.NODE_ENV === 'production') {
    throw new Error('token:dev may not be used in production');
  }
  const email = process.argv[2];
  if (!email) {
    throw new Error('Usage: npm run token:dev -- <representative or administrator email>');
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
  throw new Error(
    `No representative or administrator with email ${email}. Did you run npm run db:seed?`,
  );
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
