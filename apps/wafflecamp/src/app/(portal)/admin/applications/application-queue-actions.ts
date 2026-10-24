"use server";

import { z } from "zod";

import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import type { Result } from "@/lib/errors/result";
import type { AdminApplicationRow, ApplicationListFilters } from "@/lib/playaos/domains/applications";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

const filtersSchema = z
  .object({
    status: z.string().optional(),
    search: z.string().optional(),
    virginBurner: z.boolean().optional(),
    hasReferral: z.boolean().optional(),
  })
  .strict();
export async function loadApplicationQueue(filters: ApplicationListFilters): Promise<Result<AdminApplicationRow[]>> {
  return withErrorHandling(
    async () => {
      const parsed = filtersSchema.safeParse(filters);
      if (!parsed.success) throw new ActionError("Invalid application filters", "VALIDATION");
      const domains = await requirePlayaosAdmin();
      return domains.applications.listAdmin(parsed.data);
    },
    { action: "loadApplicationQueue" },
  );
}
