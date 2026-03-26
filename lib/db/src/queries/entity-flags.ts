import { db } from "../index";
import { people } from "../schema/people";
import { organisations } from "../schema/organisations";
import { appgs } from "../schema/appgs";
import { eq } from "drizzle-orm";

export async function setPersonAdminFlagged(id: number, flagged: boolean): Promise<boolean> {
  const [row] = await db
    .update(people)
    .set({ adminFlagged: flagged, updatedAt: new Date() })
    .where(eq(people.id, id))
    .returning({ id: people.id });
  return !!row;
}

export async function setOrganisationAdminFlagged(id: number, flagged: boolean): Promise<boolean> {
  const [row] = await db
    .update(organisations)
    .set({ adminFlagged: flagged, updatedAt: new Date() })
    .where(eq(organisations.id, id))
    .returning({ id: organisations.id });
  return !!row;
}

export async function setAppgAdminFlagged(id: number, flagged: boolean): Promise<boolean> {
  const [row] = await db
    .update(appgs)
    .set({ adminFlagged: flagged, updatedAt: new Date() })
    .where(eq(appgs.id, id))
    .returning({ id: appgs.id });
  return !!row;
}
