import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";

export interface MemberRequestAudit {
  ipAddress?: string;
  userAgent?: string;
}

/** Generic forwarding headers may be supplied by the browser and are never trusted.
 * Vercel proxy semantics: https://vercel.com/docs/headers/request-headers
 */
export function projectRequestAudit(
  requestHeaders: Pick<Headers, "get">,
  vercel: string | undefined = process.env.VERCEL,
): MemberRequestAudit {
  const candidate = vercel === "1" ? requestHeaders.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() : undefined;
  const userAgent = requestHeaders.get("user-agent")?.slice(0, 1000);
  return {
    ...(candidate && isIP(candidate) ? { ipAddress: candidate } : {}),
    ...(userAgent ? { userAgent } : {}),
  };
}

export async function readRequestAudit(): Promise<MemberRequestAudit> {
  return projectRequestAudit(await headers());
}
