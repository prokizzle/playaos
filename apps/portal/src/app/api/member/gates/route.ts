import type { NextRequest } from "next/server";

import type { GateResult } from "@playa-os/portal-data/gates";
import { getGateStatuses } from "@playa-os/portal-data/gates/server";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { getMemberApiEventScope, memberScopeNotice } from "@/lib/member-api-scope";
import { apiEventScopeError } from "@/lib/request-event-scope";
import { toResolvedReadScope } from "@/lib/resolved-read-scope";

interface GateStatuses {
  active: GateResult;
  shift: GateResult;
  shelter: GateResult;
  overallReadiness: number;
}

const openGate = (gate: "active" | "shift" | "shelter"): GateResult => ({
  gate,
  status: "unlocked",
  requirements: [],
  message: undefined,
});

/** Nothing to gate (no configured year or event): every gate open, as `checkAllGates` reports it. */
const NO_GATES: GateStatuses = {
  active: openGate("active"),
  shift: openGate("shift"),
  shelter: openGate("shelter"),
  overallReadiness: 100,
};

/** One gate, camelCase for mobile consumption. */
function toGateBody(result: GateResult) {
  return {
    gate: result.gate,
    status: result.status,
    requirements: result.requirements.map((r) => ({
      id: r.id,
      label: r.label,
      status: r.status,
      actionUrl: r.actionUrl,
      actionLabel: r.actionLabel,
    })),
    message: result.message,
  };
}

/** The response body. Every path goes through it, so the no-year fallback cannot drift in shape. */
function toGatesBody(statuses: GateStatuses) {
  return {
    active: toGateBody(statuses.active),
    shift: toGateBody(statuses.shift),
    shelter: toGateBody(statuses.shelter),
    overallReadiness: statuses.overallReadiness,
  };
}

/**
 * GET /api/member/gates
 * Returns gate statuses and requirements for the authenticated member.
 *
 * The scope is the request's (ADR-132: `?eventId=`, else the configured camp year; an ambiguous year
 * is 409 EVENT_REQUIRED), never the server clock (playa-0i3qp.11.66). The gate input comes from the
 * same `getGateStatuses` the member pages use, so the mobile gates and the portal agree on an event.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const scope = await getMemberApiEventScope(user);
    // A camp with no configured year or event yet (a fresh org, or one that never runs events) has
    // nothing to gate: every gate unlocked with no requirements, as the shifts route returns an
    // empty list, not an error home screen. 409 EVENT_REQUIRED stays for a real ambiguity.
    if (scope.kind === "year_required" && scope.reason === "no_active_year") return apiSuccess(toGatesBody(NO_GATES));
    // No event of the configured year is open to this member: the web member shell renders no gate
    // for them, so neither does this route (playa-0i3qp.11.2.61). The web shows no notice here.
    if (memberScopeNotice(scope)) return apiSuccess(toGatesBody(NO_GATES));
    const scopeError = apiEventScopeError(scope);
    if (scopeError) return scopeError;
    if (scope.kind !== "event" && scope.kind !== "annual") return apiError("Unresolved event scope", 500);

    const gateStatuses = await getGateStatuses(user.id, user.orgId, toResolvedReadScope(scope));

    return apiSuccess(toGatesBody(gateStatuses));
  } catch (error) {
    logError(error, { action: "member/gates" });
    return apiError("Failed to fetch gate statuses", 500);
  }
}
