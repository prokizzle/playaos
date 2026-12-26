import { json, withVerifiedMember } from "@/lib/app-api";

export const dynamic = "force-dynamic";

/** The signed-in member, after confirming they belong to this camp. */
export function GET(request: Request): Promise<Response> {
  return withVerifiedMember(request, async ({ member }) => json({ member }));
}
