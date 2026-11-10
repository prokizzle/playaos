/** The portal profile save hands the rendered scope to the shared writer (ADR-132). */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const writeOwnProfile = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/participation/own-profile-write", () => ({ writeOwnProfile }));

const { writeOwnProfileForScope } = await import("./write-own-profile");

const actor = { orgId: "org-1", profileId: "member-1" };

beforeEach(() => {
  writeOwnProfile.mockReset().mockResolvedValue({ preEdit: undefined, writtenKeys: [] });
});

describe("writeOwnProfileForScope", () => {
  it("writes a rendered event by its id", async () => {
    await writeOwnProfileForScope(actor, eventScopeFixture({ id: "event-a", name: "Event A" }, 2026), {}, {});
    expect(writeOwnProfile).toHaveBeenCalledWith(actor, { eventId: "event-a" }, {}, {});
  });

  it("writes a rendered annual scope by its year", async () => {
    await writeOwnProfileForScope(actor, { kind: "annual", year: 2026 }, { firstName: "Ada" }, {});
    expect(writeOwnProfile).toHaveBeenCalledWith(actor, { year: 2026 }, { firstName: "Ada" }, {});
  });
});
