import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { getPlayaosApiKey, getPlayaosApiUrl } from "../env";

const optionsSchema = z.object({
  year: z.number().int(),
  myShelterId: z.string().uuid().nullable(),
  shiftTypes: z.array(z.object({ id: z.string().uuid(), name: z.string() })),
});

/** Self-only bridge until this additive aggregate is published in the SDK. */
export async function readMobileDirectoryOptions(memberToken: string) {
  if (!memberToken) throw new Error("Directory options require a member token");
  const response = await fetch(`${getPlayaosApiUrl().replace(/\/$/, "")}/api/v1/members/me/directory-options`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${getPlayaosApiKey()}`, "X-PlayaOS-Member-Token": memberToken },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = z.object({ error: z.string().optional(), code: z.string().optional() }).safeParse(body);
    throw new ApiClientError(
      response.status,
      error.success ? (error.data.code ?? "API_ERROR") : "API_ERROR",
      error.success ? (error.data.error ?? "Directory options request failed") : "Directory options request failed",
    );
  }
  const parsed = optionsSchema.safeParse(body);
  if (!parsed.success) throw new ApiClientError(502, "INVALID_RESPONSE", "Invalid directory options response");
  return parsed.data;
}
