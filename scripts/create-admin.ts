// Creates an administrator. There is no public sign-up for administrators, so this is the way to
// add one, also in production. The password comes from an environment variable, so it doesn't end
// up in your shell history.
// Usage: ADMIN_PASSWORD='een-sterk-wachtwoord' npm run admin:create -- beheer@localheroes.nl "Naam"
import { z } from 'zod';

import { prisma } from '../src/db/prisma';
import { hashPassword } from '../src/services/password.service';
import { emailSchema, passwordSchema } from '../src/validators/common.validator';

// The same rules as the API uses for every account type.
const inputSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(2).max(100),
  password: passwordSchema,
});

async function main() {
  const parsed = inputSchema.safeParse({
    email: process.argv[2],
    name: process.argv[3],
    password: process.env.ADMIN_PASSWORD,
  });
  if (!parsed.success) {
    throw new Error(
      `Usage: ADMIN_PASSWORD=<password> npm run admin:create -- <email> <name>\n${z.prettifyError(parsed.error)}`,
    );
  }
  const { email, name, password } = parsed.data;

  // One email, one account: also refused when a parent or a club representative has this email.
  if (await prisma.accountEmail.findUnique({ where: { email } })) {
    throw new Error(`An account with email ${email} already exists`);
  }
  const administrator = await prisma.administrator.create({
    data: {
      email,
      name,
      passwordHash: await hashPassword(password),
      accountEmail: { create: { email } },
    },
  });
  console.log(`Created administrator ${administrator.id} (${administrator.email})`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
