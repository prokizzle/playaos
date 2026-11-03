import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveEventContextSelection } = vi.hoisted(() => ({ resolveEventContextSelection: vi.fn() }));
vi.mock("@playa-os/portal-auth", () => ({ resolveEventContextSelection }));

import { ANNUAL_DUES_SCOPE, authorizeSubmittedDuesScope, duesScopeToken } from "./submitted-scope";

const actor = { orgId: "org-1", profileId: "profile-1", role: "member" };
const EVENT_A = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  resolveEventContextSelection.mockReset();
});

describe("duesScopeToken", () => {
  it("binds the rendered event id, or the explicit annual marker", () => {
    expect(duesScopeToken(EVENT_A)).toBe(EVENT_A);
    expect(duesScopeToken(undefined)).toBe(ANNUAL_DUES_SCOPE);
    expect(duesScopeToken(null)).toBe(ANNUAL_DUES_SCOPE);
  });
});

describe("authorizeSubmittedDuesScope", () => {
  it("returns the annual scope without consulting event access", async () => {
    await expect(authorizeSubmittedDuesScope(actor, ANNUAL_DUES_SCOPE)).resolves.toEqual({ kind: "annual" });
    expect(resolveEventContextSelection).not.toHaveBeenCalled();
  });

  it("re-authorizes exactly the submitted event as a member read", async () => {
    const event = { id: EVENT_A, status: "published" };
    resolveEventContextSelection.mockResolvedValue(event);

    await expect(authorizeSubmittedDuesScope(actor, EVENT_A)).resolves.toEqual({ kind: "event", event });
    expect(resolveEventContextSelection).toHaveBeenCalledWith(
      actor,
      { eventId: EVENT_A, source: "url" },
      "read_member_event",
    );
  });

  it.each([
    ["the actor cannot access the event", undefined],
    ["the event is not published", { id: EVENT_A, status: "archived" }],
  ])("throws ForbiddenError when %s", async (_label, resolved) => {
    resolveEventContextSelection.mockResolvedValue(resolved);
    await expect(authorizeSubmittedDuesScope(actor, EVENT_A)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each([[undefined], [""], [42]])("throws ForbiddenError for a missing or malformed scope (%s)", async (bad) => {
    await expect(authorizeSubmittedDuesScope(actor, bad)).rejects.toBeInstanceOf(ForbiddenError);
    expect(resolveEventContextSelection).not.toHaveBeenCalled();
  });
});
