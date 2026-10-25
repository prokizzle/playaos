import "server-only";

import type { PlayaOSClient } from "@playaos/api-client";
import type { getMemberSession } from "./session";

export type BrcMemberContext = NonNullable<Awaited<ReturnType<typeof getMemberSession>>>;

interface CampReader {
  claims: { orgId: string };
  client: { org: Pick<PlayaOSClient["org"], "get"> };
}

export class MemberCampYearUnavailableError extends Error {
  constructor() {
    super("The camp year is unavailable. Please try again later or contact your camp organizers.");
    this.name = "MemberCampYearUnavailableError";
  }
}

export async function readMemberCamp(ctx: CampReader) {
  const org = await ctx.client.org.get();
  if (org.id !== ctx.claims.orgId) throw new Error("Camp configuration does not match the signed-in camp.");
  return org;
}

export async function readMemberCampYear(ctx: CampReader): Promise<number> {
  const org = await readMemberCamp(ctx);
  const year = org.configuredActiveCampYear;
  if (typeof year !== "number" || !Number.isInteger(year) || year < 1) {
    throw new MemberCampYearUnavailableError();
  }
  return year;
}
