import type { ReactNode } from "react";

import { PgDialect } from "drizzle-orm/pg-core";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const whereCalls: unknown[] = [];
  const select = vi.fn(() => {
    const chain: Record<string, unknown> = {};
    for (const method of ["from", "leftJoin"]) chain[method] = () => chain;
    chain.where = (condition: unknown) => {
      whereCalls.push(condition);
      return chain;
    };
    chain.orderBy = () => Promise.resolve([]);
    return chain;
  });
  return {
    whereCalls,
    select,
    getOperationsPageScope: vi.fn(),
    requireEventFeatureInScope: vi.fn(),
    ShelterMap: vi.fn((_props: Record<string, unknown>) => null),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/link", () => ({ default: ({ children }: { children?: ReactNode }) => children ?? null }));
vi.mock("@/lib/operations-event-scope", () => ({
  OPERATIONS_ROLE_REQUIRED: "Operations role required",
  getOperationsPageScope: h.getOperationsPageScope,
}));
vi.mock("@/lib/request-event-scope", () => ({
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireEventFeatureInScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: ({ scope }: { scope: { kind: string } }) => `scope-unavailable:${scope.kind}`,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("@playaos/ui-kit", () => ({
  Badge: ({ children }: { children?: ReactNode }) => children ?? null,
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("./shelter-map", () => ({ ShelterMap: h.ShelterMap }));

import ShelterMapPage from "./page";

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const eventScope = (status = "published") => ({
  kind: "event",
  year: 2026,
  event: { id: EVENT_A, status, name: "Burn A" },
});
const render = async () => renderToStaticMarkup(await ShelterMapPage());
const sqlOf = (condition: unknown) => new PgDialect().sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);

beforeEach(() => {
  vi.clearAllMocks();
  h.whereCalls.length = 0;
  h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: eventScope() });
});

describe("ShelterMapPage scope (ADR-132, playa-0i3qp.11.2.12)", () => {
  it("refuses without the operations role before reading anything", async () => {
    h.getOperationsPageScope.mockResolvedValue(null);

    expect(await render()).toContain("Operations role required");
    expect(h.select).not.toHaveBeenCalled();
  });

  it("shows the event picker when the year matches several events", async () => {
    h.getOperationsPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "event_required", year: 2026, candidates: [] },
    });

    expect(await render()).toContain("scope-unavailable:event_required");
    expect(h.select).not.toHaveBeenCalled();
  });

  it("maps only event A's shelters and binds A's token for drags", async () => {
    await render();

    const where = sqlOf(h.whereCalls[0]);
    expect(where.sql).toContain('"shelters"."event_id" = $');
    expect(where.sql).not.toContain('"shelters"."year"');
    expect(where.params).toContain(EVENT_A);
    expect(h.ShelterMap.mock.calls[0][0].scopeToken).toBe(EVENT_A);
  });

  it("maps the annual scope year's untagged shelters", async () => {
    h.getOperationsPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "annual", year: 2025 },
    });

    await render();

    const where = sqlOf(h.whereCalls[0]);
    expect(where.sql).toContain('"shelters"."event_id" is null');
    expect(where.params).toContain(2025);
    expect(h.ShelterMap.mock.calls[0][0].scopeToken).toBe("annual:2025");
  });

  it("renders an archived event read-only: no drag token", async () => {
    h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: eventScope("archived") });

    expect(await render()).toContain("Archived · read-only");
    expect(h.ShelterMap.mock.calls[0][0].scopeToken).toBeNull();
  });

  it("remounts the placement map when the scope changes, so no draft from event A reaches event B", async () => {
    const keyFor = async (eventId: string) => {
      const scope = { kind: "event", year: 2026, event: { id: eventId, status: "published", name: eventId } };
      h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope });
      return ((await ShelterMapPage()) as { key: string | null }).key;
    };

    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor("5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a");

    expect(keyA).toBeTruthy();
    expect(keyB).toBeTruthy();
    expect(keyB).not.toBe(keyA);
  });
});
