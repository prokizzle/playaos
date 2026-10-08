import { dbAdmin } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";

import { SettingsError } from "./admin";
export const bookkeepingOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("close"), year: z.number().int().min(2000).max(2100) }).strict(),
  z.object({ action: z.literal("rollover"), year: z.number().int().min(2000).max(2099) }).strict(),
  z
    .object({ action: z.literal("lessons"), year: z.number().int().min(2000).max(2100), text: z.string().max(100000) })
    .strict(),
]);
export async function runBookkeepingOperation(orgId: string, operation: z.infer<typeof bookkeepingOperationSchema>) {
  await dbAdmin.transaction(async (tx) => {
    const [row] = await tx.execute<{ status: string }>(
      sql`select ${campYears.status} from ${campYears} where ${campYears.orgId}=${orgId} and ${campYears.year}=${operation.year} for update`,
    );
    if (!row) throw new SettingsError("not_found", `Camp year ${operation.year} not found`);
    if (operation.action === "close") {
      if (row.status !== "active")
        throw new SettingsError("conflict", `Year ${operation.year} must be active before closing`);
      await tx
        .update(campYears)
        .set({ status: "finalized", finalizedAt: new Date().toISOString() })
        .where(and(eq(campYears.orgId, orgId), eq(campYears.year, operation.year)));
    } else if (operation.action === "lessons") {
      await tx
        .update(campYears)
        .set({ lessonsLearned: operation.text })
        .where(and(eq(campYears.orgId, orgId), eq(campYears.year, operation.year)));
    } else {
      if (row.status !== "finalized")
        throw new SettingsError("conflict", "Finalize the current year before starting the next");
      const existing = await tx.query.campYears.findFirst({
        where: and(eq(campYears.orgId, orgId), eq(campYears.year, operation.year + 1)),
      });
      if (existing) throw new SettingsError("conflict", `Year ${operation.year + 1} already exists`);
      await tx.execute(sql`select rollover_year(${orgId}::uuid,${operation.year},${operation.year + 1})`);
    }
  });
  return { success: true as const };
}
