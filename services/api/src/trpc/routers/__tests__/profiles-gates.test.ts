/**
 * Content-assertion tests for the PLA-415 plan-limit gates on the tRPC
 * profiles router. The services/api package doesn't yet have tRPC
 * procedure-runner test infrastructure, so these are tripwires that pin
 * the migration's required SQL/source fragments. Behavioral tests for
 * the procedures themselves are tracked separately.
 */

import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(resolve(__dirname, "../profiles.ts"), "utf8");

describe("tRPC profiles router — plan-limit gate wiring (PLA-415)", () => {
  it("imports runWithCapGate and PlanLimitError from @playa-os/db", () => {
    expect(SOURCE).toMatch(/runWithCapGate/);
    expect(SOURCE).toMatch(/PlanLimitError/);
    expect(SOURCE).toContain('from "@playa-os/db"');
  });

  it("translates PlanLimitError into a tRPC FORBIDDEN response", () => {
    // runWithCapGateTRPC is the only place that maps PlanLimitError → TRPCError.
    // Pinning it here means per-procedure assertions below can stay focused on
    // whether the gate fires at all, not on how the error is shaped.
    expect(SOURCE).toMatch(/function runWithCapGateTRPC\b/);
    expect(SOURCE).toMatch(/instanceof PlanLimitError/);
    expect(SOURCE).toMatch(/code: "FORBIDDEN"/);
  });

  it("updateRole gates on admins limit only on promotions of counted-status profiles, skipping swaps", () => {
    // Slice the updateRole procedure body so a stray match elsewhere can't
    // satisfy the assertion. updateRole spans from its name to the next
    // procedure's name.
    const start = SOURCE.indexOf("updateRole: adminProcedure");
    const end = SOURCE.indexOf("updateStatus: adminProcedure", start);
    // `>= 0` rather than `> 0` — `indexOf` returns 0 for a match at file
    // start, which is unlikely (imports come first) but the test should
    // assert "found" not "found and not at offset 0".
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const slice = SOURCE.slice(start, end);

    expect(slice).toMatch(/input\.role === "admin"/);
    expect(slice).toMatch(/input\.role === "super_admin"/);
    // Lock-without-automatic-cap-check wrapper used (TOCTOU fix): profile is
    // re-read inside the lock so the promotion decision can't race.
    expect(slice).toMatch(/runWithOrgLockTRPC\(ctx\.orgId,/);
    expect(slice).toMatch(/checkPlanLimit\(ctx\.orgId, "admins", tx\)/);
    // Swap-within-admin-tier (admin ↔ super_admin) must skip the gate —
    // countUsage("admins") already includes the profile being updated, so
    // gating would block legitimate swaps at capacity. Pin that the gate
    // is conditional on a current-role lookup, not just the target role.
    expect(slice).toMatch(/isPromotion/);
    expect(slice).toMatch(/current\.role !== "admin"/);
    expect(slice).toMatch(/current\.role !== "super_admin"/);
    // Gate also skips when the profile's status doesn't count against the cap
    // (pending promotions don't consume an admin slot).
    expect(slice).toMatch(/statusCountsAgainstAdminCap\(current\.status\b/);
  });

  it("invite gates members on counted statuses AND admins on admin/super_admin role in counted status", () => {
    const start = SOURCE.indexOf("invite: adminProcedure");
    const end = SOURCE.indexOf("updateFull: adminProcedure", start);
    // `>= 0` rather than `> 0` — `indexOf` returns 0 for a match at file
    // start, which is unlikely (imports come first) but the test should
    // assert "found" not "found and not at offset 0".
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const slice = SOURCE.slice(start, end);

    // Use the shared statusCountsAgainstMemberCap predicate rather than a
    // literal status check — keeps this gate's accounting in sync with
    // countUsage's predicate (single source of truth).
    expect(slice).toMatch(/statusCountsAgainstMemberCap\(input\.status\)/);
    expect(slice).toMatch(/limitNames\.push\("members"\)/);
    // Admin cap fires for admin/super_admin invites only when the status
    // counts against the cap — mirrors countUsage("admins") predicate so
    // pending admin invites don't consume a slot.
    expect(slice).toMatch(/input\.role === "admin"/);
    expect(slice).toMatch(/input\.role === "super_admin"/);
    expect(slice).toMatch(/statusCountsAgainstAdminCap\(input\.status\)/);
    expect(slice).toMatch(/limitNames\.push\("admins"\)/);
    // Both caps accumulate into a single limitNames array passed to a single
    // runWithCapGateTRPC call — one lock, one transaction, both checks —
    // so an admin+active invite cannot bypass either cap.
    expect(slice).toMatch(/runWithCapGateTRPC\(ctx\.orgId, limitNames,/);
  });

  it("updateRole throws NotFound when profile doesn't exist (avoids gate masking bad profileId)", () => {
    const start = SOURCE.indexOf("updateRole: adminProcedure");
    const end = SOURCE.indexOf("updateStatus: adminProcedure", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const slice = SOURCE.slice(start, end);
    // Profile lookup must surface a NotFoundError, not let the gate throw
    // FORBIDDEN (which would mask a bad profileId) or let the UPDATE silently
    // no-op on zero matched rows.
    expect(slice).toMatch(/throw new NotFoundError\("Profile", input\.profileId\)/);
  });

  it("updateStatus gates members cap on transitions into a counted status", () => {
    // Closes the invite-pending → updateStatus-approve bypass that would
    // otherwise skip the invite-time member gate by deferring promotion
    // to a separate call. Pin that the gate fires only when the count
    // goes UP (was not counted → now counts), not on every status change.
    const start = SOURCE.indexOf("updateStatus: adminProcedure");
    const end = SOURCE.indexOf("updatePartial: adminProcedure", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const slice = SOURCE.slice(start, end);

    // Outer guard: only enter the locked path when the target status counts.
    // targetStatus is the narrowed alias for input.status (assertion-function
    // narrowing doesn't carry into async closures, so a local is used).
    expect(slice).toMatch(/statusCountsAgainstMemberCap\((?:input\.status|targetStatus)\)/);
    // Profile is re-read inside the lock (TOCTOU fix): fresh.status drives
    // whether the cap check fires, not a pre-lock snapshot.
    expect(slice).toMatch(/statusCountsAgainstMemberCap\(fresh\.status\b/);
    // Lock-without-automatic-cap-check wrapper; cap check is conditional.
    expect(slice).toMatch(/runWithOrgLockTRPC\(ctx\.orgId,/);
    expect(slice).toMatch(/checkPlanLimit\(ctx\.orgId, "members", tx\)/);
    // Admin cap also fires when an admin-role profile transitions into a counted
    // status — closes the "invite as pending admin, then approve" bypass.
    expect(slice).toMatch(/fresh\.role === "admin"/);
    expect(slice).toMatch(/fresh\.role === "super_admin"/);
    expect(slice).toMatch(/statusCountsAgainstAdminCap\(fresh\.status\b/);
    expect(slice).toMatch(/checkPlanLimit\(ctx\.orgId, "admins", tx\)/);
  });

  it("no stale TODO(PLA-415) markers remain", () => {
    expect(SOURCE).not.toMatch(/TODO\(PLA-415\)/);
  });
});

describe("tRPC profiles router — plan-limit gate logging (PLA-420)", () => {
  it("mapPlanLimitError logs plan_limit_rejected at info for PlanLimitError", () => {
    // Billing-funnel signal: expected cap rejections must be observable.
    // Format swapped to structured JSON in PR #550 (observability overhaul) —
    // event name lives in `event` field, no bracketed prefix.
    expect(SOURCE).toContain('event: "plan_limit_rejected"');
    expect(SOURCE).toMatch(/console\.info\(\s*JSON\.stringify\(/);
  });

  it("mapPlanLimitError logs gate-internal failures at error for unknown errors", () => {
    // Gate-internal failures (DB unreachable, schema drift) must be loud.
    expect(SOURCE).toContain('event: "plan_limit_gate_error"');
    expect(SOURCE).toMatch(/console\.error\(\s*JSON\.stringify\(/);
  });

  it("mapPlanLimitError skips error log for ApiError and TRPCError", () => {
    // Domain errors and TRPC errors thrown inside the lock are expected control-flow,
    // not gate malfunctions — excluding them prevents false billing-gate alarms.
    expect(SOURCE).toMatch(/!\(err instanceof ApiError\)/);
    expect(SOURCE).toMatch(/!\(err instanceof TRPCError\)/);
  });

  it("mapPlanLimitError includes orgId in both log lines", () => {
    // orgId is the key field for correlating billing events to an org.
    const start = SOURCE.indexOf("function mapPlanLimitError");
    const end = SOURCE.indexOf("async function runWithCapGateTRPC", start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const slice = SOURCE.slice(start, end);
    // Anchor after the opening brace so the function signature (which contains
    // "orgId" as a parameter name) can't satisfy these assertions vacuously.
    const bodyStart = slice.indexOf("{");
    expect(bodyStart).toBeGreaterThanOrEqual(0);
    const body = slice.slice(bodyStart + 1);
    // Both the info branch and error branch must reference orgId in the log payload.
    const errorEventIdx = body.indexOf('event: "plan_limit_gate_error"');
    expect(errorEventIdx).toBeGreaterThanOrEqual(0);
    const infoBranch = body.slice(0, errorEventIdx);
    const errorBranch = body.slice(errorEventIdx);
    expect(infoBranch).toMatch(/orgId/);
    expect(errorBranch).toMatch(/orgId/);
  });

  it("runWithCapGateTRPC and runWithOrgLockTRPC pass orgId to mapPlanLimitError", () => {
    // The mapPlanLimitError signature now requires orgId — callers must pass it.
    // Arrow-function closures are the idiomatic way (no partial application).
    expect(SOURCE).toMatch(/runWithCapGate\(.*\)\.catch\(\(err\) => mapPlanLimitError\(orgId, err\)\)/);
    expect(SOURCE).toMatch(/runWithOrgLock\(.*\)\.catch\(\(err\) => mapPlanLimitError\(orgId, err\)\)/);
  });
});
