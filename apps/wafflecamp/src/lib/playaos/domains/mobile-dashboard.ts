import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { getPlayaosApiKey, getPlayaosApiUrl } from "../env";

const text = z.string().nullable();
export const mobileDashboardSchema = z.object({
  year: z.number().int(),
  failedSections: z.array(z.enum(["profile", "payment", "documents", "shelter", "shifts", "dates"])),
  profile: z.object({
    id: z.string(),
    name: text,
    email: text,
    role: text,
    status: text,
    playaName: text,
    homeCity: text,
    profilePhotoUrl: text,
    isAttendingThisYear: z.boolean(),
  }),
  hasPaidBaseDues: z.boolean(),
  payment: z
    .object({
      status: text,
      amountOwed: z.number().nullable(),
      amountPaid: z.number().nullable(),
      remaining: z.number().nullable(),
    })
    .nullable(),
  shelter: z.object({ id: z.string(), name: text, type: z.string() }).nullable(),
  upcomingShifts: z.array(
    z.object({
      id: z.string(),
      date: z.string(),
      startTime: z.string(),
      endTime: z.string(),
      type: z.string().optional(),
    }),
  ),
  unsignedDocumentsCount: z.number().int().nonnegative(),
  importantDates: z.array(
    z.object({ id: z.string(), title: z.string(), date: z.string(), description: text, category: text }),
  ),
  referralLink: text,
});

/** ADR-108 bridge until an SDK release includes this additive self contract. */
export function buildMobileDashboardDomain(memberToken: string) {
  return {
    async read(dateFrom: string) {
      if (!memberToken) throw new Error("Member dashboard requires a member token");
      const response = await fetch(
        `${getPlayaosApiUrl().replace(/\/$/, "")}/api/v1/members/me/mobile-dashboard?${new URLSearchParams({ dateFrom })}`,
        {
          cache: "no-store",
          headers: { Authorization: `Bearer ${getPlayaosApiKey()}`, "X-PlayaOS-Member-Token": memberToken },
        },
      );
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const error = z.object({ error: z.string().optional(), code: z.string().optional() }).safeParse(body);
        throw new ApiClientError(
          response.status,
          error.success ? (error.data.code ?? "API_ERROR") : "API_ERROR",
          error.success ? (error.data.error ?? "Dashboard request failed") : "Dashboard request failed",
        );
      }
      const parsed = mobileDashboardSchema.safeParse(body);
      if (!parsed.success) throw new ApiClientError(502, "INVALID_RESPONSE", "Invalid dashboard response");
      return parsed.data;
    },
  };
}
