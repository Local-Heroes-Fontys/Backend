import { prisma } from '../../src/db/prisma';
import type { Prisma } from '../../src/generated/prisma/client';
import type { ApprovalStatus } from '../../src/generated/prisma/enums';

// Writing activities straight into the database, for tests that need one without going through
// the API. An activity's content lives in versions (see `ActivityVersion` in schema.prisma), so
// these keep the same rules as the repository: an APPROVED version is the activity's approved one.

/**
 * An activity with one version. `version` is the content (and the decision, default PENDING);
 * time slots and cost items can be created with it. Returns the ids of both.
 */
export async function insertActivity(
  clubId: number,
  version: Prisma.ActivityVersionUncheckedCreateWithoutActivityInput,
) {
  const activity = await prisma.activity.create({
    data: { clubId, versions: { create: version } },
    include: { versions: true },
  });
  const [{ id: versionId, approvalStatus }] = activity.versions;
  if (approvalStatus === 'APPROVED') {
    await prisma.activity.update({
      where: { id: activity.id },
      data: { approvedVersionId: versionId },
    });
  }
  return { id: activity.id, versionId };
}

/**
 * Sets the decision on the activity's newest version, as an administrator would (`reviewedAt` is
 * empty only for PENDING). APPROVED makes it the approved version; anything else takes the activity
 * offline, like sending back the approved version itself.
 */
export async function setActivityStatus(
  id: number,
  approvalStatus: ApprovalStatus,
  reviewNote: string | null = null,
) {
  const newest = await newestVersion(id);
  await prisma.activityVersion.update({
    where: { id: newest.id },
    data: {
      approvalStatus,
      reviewNote,
      reviewedAt: approvalStatus === 'PENDING' ? null : new Date(),
    },
  });
  await prisma.activity.update({
    where: { id },
    data: { approvedVersionId: approvalStatus === 'APPROVED' ? newest.id : null },
  });
}

/**
 * A change from the club that waits for a review, as PUT /api/activities/:id makes it: a newer
 * PENDING version with the same content plus `changes`. The approved version stays.
 */
export async function insertPendingChange(
  activityId: number,
  changes: Partial<Prisma.ActivityVersionUncheckedCreateInput> = {},
) {
  const { sportId, name, description, minAge, maxAge, locationType, location } =
    await newestVersion(activityId);
  return prisma.activityVersion.create({
    data: {
      activityId,
      sportId,
      name,
      description,
      minAge,
      maxAge,
      locationType,
      location,
      ...changes,
    },
  });
}

/** The version the club and the administrator see (the highest id). */
export function newestVersion(activityId: number) {
  return prisma.activityVersion.findFirstOrThrow({
    where: { activityId },
    orderBy: { id: 'desc' },
  });
}
