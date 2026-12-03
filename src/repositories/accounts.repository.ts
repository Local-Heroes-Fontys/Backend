import { prisma } from '../db/prisma';

// Questions about accounts of every role at once. An email belongs to at most one account: the
// account_emails table guarantees that (see schema.prisma). Every repository that creates an
// account registers its email in the same write, with `registerEmail()`.

/** The nested write that registers a new account's email; refused (P2002) when it is taken. */
export function registerEmail(email: string) {
  return { create: { email } };
}

/**
 * The account that has this email, of whatever role, with what login needs (the password hash,
 * and for a representative whether the club is blocked). Never send these records to the client.
 */
export async function findAccountByEmail(email: string) {
  const [parent, representative, administrator] = await Promise.all([
    prisma.parent.findUnique({ where: { email } }),
    prisma.clubRepresentative.findUnique({
      where: { email },
      include: { club: { select: { blockedAt: true } } },
    }),
    prisma.administrator.findUnique({ where: { email } }),
  ]);
  if (parent) return { role: 'parent' as const, account: parent };
  if (representative) return { role: 'club_representative' as const, account: representative };
  if (administrator) return { role: 'administrator' as const, account: administrator };
  return null;
}

/** For a clear 409 before trying to create an account. The unique key stays the final check. */
export async function isEmailInUse(email: string): Promise<boolean> {
  return (
    (await prisma.accountEmail.count({ where: { email } })) > 0 ||
    (await findAccountByEmail(email)) !== null
  );
}
