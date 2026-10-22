import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed", "camp_has"],
  PACKING_ITEM_CARD_ACTIONS: ["have", "need", "nope", "packed", "camp_has", "hide"],
  JOINABLE_PACKING_SOURCES: ["community"],
  CONTAINER_TYPES: ["hdx_tote", "suitcase", "box", "bag", "other"],
  COMMUNITY_PACKING_LIST: [],
}));
vi.mock("@playa-os/shared/playa", () => ({}));

import { CREATES, READS, READS_EXTERNAL, SENDS_EXTERNAL, UPDATES } from "./annotations";
import { registerCampAdminTools } from "./camp-admin";
import { registerCampReadTools } from "./camp-read";
import { registerCampWriteTools } from "./camp-write";
import { registerPublicTools } from "./public";
import { registerPublicReadTools } from "./public-read";
import { registerPublicWriteTools } from "./public-write";
import { registerReadTools } from "./read";
import { registerWriteTools } from "./write";

/**
 * Every tool must declare annotations (PLA-1044).
 *
 * They are what a host consults to decide whether a call can run without asking the user, and
 * the spec's defaults are the pessimistic ones — `destructiveHint` and `openWorldHint` both
 * default to true. So an unannotated read like `playaos_list_events` presents as being exactly
 * as consequential as `playaos_send_email`, which fires irreversible mail through Brevo.
 *
 * Before this, zero of the 30 registrations carried any. The point of the test is that a new
 * tool cannot quietly join them.
 */

interface RegisteredTool {
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

function registerAll(): Record<string, RegisteredTool> {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPublicTools(server);
  registerPublicReadTools(server);
  registerPublicWriteTools(server);
  registerCampAdminTools(server);
  registerCampReadTools(server);
  registerCampWriteTools(server);
  registerReadTools(server);
  registerWriteTools(server);
  return (server as unknown as { _registeredTools: Record<string, RegisteredTool> })._registeredTools;
}

describe("tool annotations", () => {
  const tools = registerAll();
  const names = Object.keys(tools);

  it("registers every tool surface", () => {
    // Guards the guard: if a registrar stopped contributing, the per-tool loops below would
    // pass by checking fewer tools rather than failing.
    // ADR-118 retires similarity; ADR-119 adds vehicles and typed detail reads.
    // list/get/create tools on the org-key read/write surface.
    expect(names.length, "expected all tool surfaces to register").toBe(59);
  });

  it.each(Object.keys(tools))("%s declares annotations", (name) => {
    expect(tools[name].annotations, `${name} has no annotations`).toBeDefined();
  });

  it.each(Object.keys(tools))("%s declares openWorldHint explicitly", (name) => {
    // Defaults to true when omitted, which would advertise every local database read as
    // reaching out to the open internet.
    expect(tools[name].annotations?.openWorldHint, `${name} openWorldHint`).toBeTypeOf("boolean");
  });

  it("states destructive and idempotent hints on exactly the mutating tools", () => {
    for (const [name, tool] of Object.entries(tools)) {
      const a = tool.annotations ?? {};
      if (a.readOnlyHint) {
        // The spec defines these two only for non-read-only tools; asserting them on a read
        // would imply a meaning they do not carry.
        expect(a.destructiveHint, `${name} is read-only but declares destructiveHint`).toBeUndefined();
        expect(a.idempotentHint, `${name} is read-only but declares idempotentHint`).toBeUndefined();
      } else {
        expect(a.destructiveHint, `${name} mutates but omits destructiveHint`).toBeTypeOf("boolean");
        expect(a.idempotentHint, `${name} mutates but omits idempotentHint`).toBeTypeOf("boolean");
      }
    }
  });

  it("uses one of the shared shapes, never an ad-hoc literal", () => {
    const shapes = [READS, READS_EXTERNAL, CREATES, UPDATES, SENDS_EXTERNAL];
    for (const [name, tool] of Object.entries(tools)) {
      // Keeps the classification reviewable in annotations.ts instead of drifting across
      // 30 call sites. A genuinely new shape should be added there, with its rationale.
      //
      // Deep equality, not JSON.stringify comparison: serialising is sensitive to key
      // insertion order, so an annotation with the same hints written in a different order
      // would fail despite being semantically identical.
      expect(
        shapes.some((shape) => {
          try {
            expect(tool.annotations).toEqual(shape);
            return true;
          } catch {
            return false;
          }
        }),
        `${name} uses an annotation shape not defined in annotations.ts: ${JSON.stringify(tool.annotations)}`,
      ).toBe(true);
    }
  });

  describe("the classifications that carry real risk", () => {
    it("marks playaos_send_email as irreversible and open-world", () => {
      // It calls Brevo over the network and delivers to real people. Nothing can unsend it,
      // and calling twice sends twice — the one tool a host should always confirm.
      expect(tools.playaos_send_email?.annotations).toEqual(SENDS_EXTERNAL);
    });

    it("marks playaos_collect_dues read-only despite living in write.ts", () => {
      // Verified against the handler: it calls getProfileById + getDuesStatus and returns a
      // payment link. It charges nobody and writes nothing. Classified by what it does, not
      // by which file registers it.
      expect(tools.playaos_collect_dues?.annotations).toEqual(READS);
    });

    it("marks playaos_approve_member as sending mail, because it does", () => {
      // It passes `notify: true` into transitionApplicationForOrg, which sends an
      // ApplicationStatusEmail after commit. Nothing in camp-write.ts's own body calls
      // sendEmail, which is exactly why this was first misfiled as a plain update.
      expect(tools.playaos_approve_member?.annotations).toEqual(SENDS_EXTERNAL);
    });

    it("does not promise idempotency for tools that reject a retry", () => {
      // signUpMemberForShift throws ConflictError("Already signed up for this shift") and
      // transitionApplicationForOrg throws ContractError("Application was already updated").
      // A host retrying after a timeout gets an error, not the success idempotency implies.
      expect(tools.playaos_signup_shift?.annotations?.idempotentHint).toBe(false);
      expect(tools.playaos_approve_member?.annotations?.idempotentHint).toBe(false);
    });

    it("marks vote_packing_item idempotent but create_listing not", () => {
      // "Your vote is changeable, not stackable" — re-voting settles on the same state, so a
      // retry is safe. Creating a listing twice creates two listings.
      expect(tools.playaos_vote_packing_item?.annotations?.idempotentHint).toBe(true);
      expect(tools.playaos_create_listing?.annotations?.idempotentHint).toBe(false);
    });

    it("never marks a read-only tool destructive", () => {
      for (const [name, tool] of Object.entries(tools)) {
        if (tool.annotations?.readOnlyHint) {
          expect(tool.annotations.destructiveHint, `${name}`).not.toBe(true);
        }
      }
    });
  });
});
