import type { PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createServiceClient } from "@/lib/supabase/server";

import { buildInvitationsDomain } from "./invitations";

vi.mock("@/lib/supabase/server", () => ({ createServiceClient: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe("invitations", () => {
  it("walks every page and distinguishes count eligibility from sanitized invite previews", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({
        data: [
          { id: "1", firstName: "<Ada>", lastName: "Lovelace", email: "ada@example.com", invitedAt: null },
          { id: "2", email: "sent@example.com", invitedAt: "2026-01-01" },
          { id: "3", email: "bad@@example.com", invitedAt: null },
        ],
        nextCursor: "next",
      })
      .mockResolvedValueOnce({
        data: [
          { id: "4", firstName: "Bob", lastName: "", email: "bob@example.com", invitedAt: null },
          { id: "5", email: "bad@example", invitedAt: null },
        ],
        nextCursor: null,
      });
    const getClient = () => ({ members: { list } }) as unknown as PlayaOSClient;
    expect(await buildInvitationsDomain(getClient, "playaos").listUninvited()).toEqual([
      { id: "1", name: "Ada Lovelace", email: "ada@example.com" },
      { id: "4", name: "Bob", email: "bob@example.com" },
    ]);
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ statuses: "active,registered", cursor: "next" }));
    expect(createServiceClient).not.toHaveBeenCalled();
  });

  it("does not classify a missing admin projection as an uninvited member", async () => {
    const list = vi.fn().mockResolvedValue({ data: [{ id: "1", email: "ada@example.com" }], nextCursor: null });
    const getClient = () => ({ members: { list } }) as unknown as PlayaOSClient;
    expect(await buildInvitationsDomain(getClient, "playaos").countUninvited()).toBe(0);
  });

  it("preserves legacy count query and surfaces database failure", async () => {
    const query: Record<string, unknown> = {};
    for (const method of ["select", "is", "in", "not", "neq", "like"]) query[method] = vi.fn(() => query);
    // biome-ignore lint/suspicious/noThenProperty: emulate the awaited Supabase query
    query.then = (resolve: (value: unknown) => void) => resolve({ count: null, error: { message: "offline" } });
    vi.mocked(createServiceClient).mockReturnValue({ from: vi.fn(() => query) } as never);
    await expect(buildInvitationsDomain(vi.fn(), "legacy").countUninvited()).rejects.toThrow("offline");
    expect(query.in).toHaveBeenCalledWith("status", ["active", "registered"]);
  });
});
