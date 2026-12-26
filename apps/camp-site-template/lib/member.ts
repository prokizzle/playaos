// Signed-in member reads. The PlayaOS API verifies the member's access token and resolves the camp
// profile (ADR-086/121); this site only checks that the profile belongs to its own org.
import "server-only";

import { ApiClientError, ApiErrorCode, type MemberDashboard, type PlayaOSClient } from "@playaos/api-client";
import { z } from "zod";

import type { Env } from "./config";
import { type Loaded, unavailable } from "./loaded";
import { playaosClient } from "./playaos";

export interface MemberIdentity {
  profileId: string;
  orgId: string;
  name: string | null;
  email: string;
  role: string;
}

/** Roles that may open the member area. Applicants are signed in but not members yet. */
const MEMBER_ROLES = new Set(["member", "admin", "super_admin"]);

export type MemberCheck =
  | { status: "ok"; member: MemberIdentity; client: PlayaOSClient }
  | { status: "unconfigured"; missing: string[] }
  /** The token is missing, expired or revoked: sign in again. */
  | { status: "signed-out" }
  /** Signed in, but not a member of this camp. */
  | { status: "forbidden"; reason: "other-camp" | "not-a-member" }
  | { status: "unavailable"; message: string };

const isAuthRefusal = (error: unknown) => error instanceof ApiClientError && error.status === 401;

/** Resolves who `accessToken` belongs to and confirms they are a member of this camp. */
export async function verifyMember(accessToken: string, env: Env = process.env): Promise<MemberCheck> {
  const client = playaosClient(env);
  if (!client.ok) return { status: "unconfigured", missing: client.missing };
  const memberClient = client.config.withMember(accessToken);
  const [orgResult, memberResult] = await Promise.allSettled([client.config.org.get(), memberClient.members.get("me")]);
  // The org call carries only this site's key: its failure is a site problem, never the member's.
  if (orgResult.status === "rejected") return unavailable(orgResult.reason, "org.get");
  if (memberResult.status === "rejected") {
    if (isAuthRefusal(memberResult.reason)) return { status: "signed-out" };
    return unavailable(memberResult.reason, "members.get(me)");
  }
  const org = orgResult.value;
  const member = memberResult.value;
  if (member.orgId !== org.id) return { status: "forbidden", reason: "other-camp" };
  if (!MEMBER_ROLES.has(member.role ?? "")) return { status: "forbidden", reason: "not-a-member" };
  return {
    status: "ok",
    client: memberClient,
    member: {
      profileId: member.id,
      orgId: member.orgId,
      name: member.name,
      email: member.email,
      role: member.role ?? "",
    },
  };
}

const candidatesSchema = z.object({
  candidates: z.array(z.object({ id: z.string(), name: z.string() })).min(1),
});

export type DashboardResult =
  | Loaded<MemberDashboard>
  /** The request named no event and the camp has several: ask the member to pick one. */
  | { status: "event-required"; candidates: { id: string; name: string }[] };

/** The member's dashboard for one event. */
export async function loadDashboard(memberClient: PlayaOSClient, eventId: string | null): Promise<DashboardResult> {
  try {
    const data = await memberClient.members.dashboard(eventId ? { eventId } : undefined);
    return { status: "ok", data };
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 409 && error.code === ApiErrorCode.EVENT_REQUIRED) {
      const parsed = candidatesSchema.safeParse(error.details);
      if (parsed.success) return { status: "event-required", candidates: parsed.data.candidates };
    }
    return unavailable(error, "members.dashboard");
  }
}
