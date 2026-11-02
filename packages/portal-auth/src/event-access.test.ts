import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { describe, expect, it } from "vitest";

import { assertEventAccess } from "./event-access";

const member = { orgId: "org-1", profileId: "profile-1", role: "member" };
const event = { orgId: "org-1", status: "published" as const };

describe("assertEventAccess", () => {
  it("allows published descriptions to org profiles without exposing roster access", () => {
    expect(() => assertEventAccess(member, event, null, "read_description")).not.toThrow();
    expect(() => assertEventAccess(member, event, null, "read_member_event")).toThrow(ForbiddenError);
    expect(() => assertEventAccess(member, event, null, "read_roster")).toThrow(ForbiddenError);
  });

  it("requires the authenticated profile's published participation for member event context", () => {
    const own = { profileId: member.profileId };
    expect(() => assertEventAccess(member, event, own, "read_member_event")).not.toThrow();
    expect(() => assertEventAccess({ ...member, role: "admin" }, event, null, "read_member_event")).toThrow(
      ForbiddenError,
    );
    expect(() => assertEventAccess(member, { ...event, status: "archived" }, own, "read_member_event")).toThrow(
      ForbiddenError,
    );
  });

  it("restricts draft visibility and administration to org admins", () => {
    const draft = { ...event, status: "draft" as const };
    expect(() => assertEventAccess(member, draft, null, "read_description")).toThrow(ForbiddenError);
    expect(() => assertEventAccess({ ...member, role: "admin" }, draft, null, "manage")).not.toThrow();
  });

  it("allows admin management of archives while participants remain read-only", () => {
    const own = { profileId: member.profileId };
    expect(() => assertEventAccess(member, event, own, "mutate_own")).not.toThrow();
    const archived = { ...event, status: "archived" as const };
    expect(() => assertEventAccess(member, archived, own, "mutate_own")).toThrow(ForbiddenError);
    expect(() => assertEventAccess(member, archived, own, "read_own")).not.toThrow();
    expect(() => assertEventAccess({ ...member, role: "admin" }, archived, null, "manage")).not.toThrow();
    expect(() => assertEventAccess(member, { ...event, status: "archived" }, null, "read_description")).toThrow(
      ForbiddenError,
    );
  });

  it("does not treat a participant as an organization administrator or permit cross-org access", () => {
    expect(() => assertEventAccess(member, event, { profileId: member.profileId }, "manage")).toThrow(ForbiddenError);
    expect(() => assertEventAccess(member, { ...event, orgId: "org-2" }, null, "read_description")).toThrow(
      ForbiddenError,
    );
  });
});
