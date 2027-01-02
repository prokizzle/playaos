import type { ReactElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tier: vi.fn(), scope: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => <a href={href}>{children as never}</a>,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { query: { feeTiers: { findFirst: m.tier } } } }));
vi.mock("@/lib/request-event-scope", () => ({ getYearEventScope: m.scope }));

const { FeeTierReminder } = await import("./fee-tier-reminder");

const actor = { orgId: "org-1", profileId: "p-1", role: "admin" };
const render = async () => renderToStaticMarkup((await FeeTierReminder({ actor, year: 2028 })) as ReactElement);

beforeEach(() => {
  m.tier.mockReset().mockResolvedValue(undefined);
  m.scope.mockReset().mockResolvedValue({ kind: "event", year: 2028, event: { id: "ev-2028" } });
});

describe("FeeTierReminder", () => {
  it("reminds and links to the year's own event when it has no fee tiers", async () => {
    const html = await render();
    expect(m.scope).toHaveBeenCalledWith(actor, "manage", 2028);
    expect(html).toContain("2028 has no fee tiers yet.");
    expect(html).toContain('href="/admin/settings/fees?eventId=ev-2028"');
  });

  it("links to the fees page alone when the year has no event", async () => {
    m.scope.mockResolvedValue({ kind: "annual", year: 2028 });
    expect(await render()).toContain('href="/admin/settings/fees"');
  });

  it("says nothing once a tier exists", async () => {
    m.tier.mockResolvedValue({ id: "t-1" });
    expect(await FeeTierReminder({ actor, year: 2028 })).toBeNull();
  });

  it("says nothing, and reads no tiers, when the year has no single usable event", async () => {
    m.scope.mockResolvedValue({ kind: "year_event_unresolved", year: 2028, blocker: "camp_year_event_ambiguous" });
    expect(await FeeTierReminder({ actor, year: 2028 })).toBeNull();
    expect(m.tier).not.toHaveBeenCalled();
  });
});
