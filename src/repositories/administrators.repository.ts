import { prisma } from '../db/prisma';

// These records contain the password hash, so they must never be sent to the client as-is.

export function findAdministratorById(id: number) {
  return prisma.administrator.findUnique({ where: { id } });
}

export function findAdministratorByEmail(email: string) {
  return prisma.administrator.findUnique({ where: { email } });
}
