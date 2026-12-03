import { prisma } from '../db/prisma';
import { Prisma } from '../generated/prisma/client';
import { activityInclude, visibleToParentsWhere } from './activities.repository';

// EN: Every query returns the saved entry with the full activity, so the service can build the
// same activity response as GET /activities.
// NL: Elke query geeft de opgeslagen regel terug met de volledige activiteit, zodat de service
// dezelfde activiteit-response kan maken als GET /activities.
const savedActivityInclude = {
  activity: { include: activityInclude },
} satisfies Prisma.SavedActivityInclude;

// EN: Saving twice is not an error: the existing entry is returned and keeps its first savedAt.
// `created` tells whether this call made the entry, so the controller can answer 201 or 200.
// NL: Twee keer opslaan is geen fout: je krijgt de bestaande regel terug, met de eerste savedAt.
// `created` zegt of deze aanroep de regel heeft gemaakt, zodat de controller 201 of 200 geeft.
export async function saveActivity(childId: number, activityId: number) {
  try {
    const saved = await prisma.savedActivity.create({
      data: { childId, activityId },
      include: savedActivityInclude,
    });
    return { saved, created: true };
  } catch (err) {
    // EN: The primary key refuses a second entry for the same child and activity (also when two
    // saves happen at the same moment). The entry exists then, so return that one.
    // NL: De primary key weigert een tweede regel voor hetzelfde kind en dezelfde activiteit (ook
    // als er twee keer tegelijk wordt opgeslagen). De regel bestaat dan al, dus die geven we terug.
    if (!isAlreadySaved(err)) throw err;
    const saved = await prisma.savedActivity.findUniqueOrThrow({
      where: { childId_activityId: { childId, activityId } },
      include: savedActivityInclude,
    });
    return { saved, created: false };
  }
}

/**
 * EN: Returns false when this activity was not saved for this child.
 * NL: Geeft false als deze activiteit niet was opgeslagen voor dit kind.
 */
export async function removeSavedActivity(childId: number, activityId: number): Promise<boolean> {
  const { count } = await prisma.savedActivity.deleteMany({ where: { childId, activityId } });
  return count === 1;
}

// EN: Newest first. activityId breaks ties, so the order is the same every time. Only activities
// parents may see: one that is being reviewed again is left out until it is approved.
// NL: Nieuwste eerst. Bij dezelfde tijd beslist activityId, zodat de volgorde altijd gelijk is.
// Alleen activiteiten die ouders mogen zien: een activiteit die opnieuw wordt beoordeeld, ontbreekt
// tot die is goedgekeurd.
export function findSavedActivities(childId: number) {
  return prisma.savedActivity.findMany({
    where: { childId, activity: visibleToParentsWhere },
    include: savedActivityInclude,
    orderBy: [{ savedAt: 'desc' }, { activityId: 'asc' }],
  });
}

// EN: P2002 is Prisma's error code for "unique constraint failed", here the (child, activity) key.
// NL: P2002 is de foutcode van Prisma voor "unique constraint failed", hier de sleutel (kind, activiteit).
function isAlreadySaved(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}
