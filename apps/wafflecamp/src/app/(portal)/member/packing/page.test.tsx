import type { ReactElement } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  backend: { value: "legacy" as "legacy" | "playaos" },
  createClient: vi.fn(),
  requirePlayaosMember: vi.fn(),
  getList: vi.fn(),
}));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => mocks.backend.value }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: async () => ({ kind: "none" }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: mocks.requirePlayaosMember }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("./actions", () => ({ updateItemStatus: vi.fn(), addCustomItem: vi.fn(), deleteCustomItem: vi.fn() }));
vi.mock("./packing-list", () => ({ PackingList: () => null }));

import { ShellScopeMatch } from "@/components/member/shell-scope";

import { PackingList } from "./packing-list";
import MemberPackingPage from "./page";

type PackingListProps = { categories: unknown[]; items: unknown[] };

function packingListProps(page: ReactElement): PackingListProps {
  // The whole page renders under ShellScopeMatch, which compares its scope with the member shell's.
  if (page.type !== ShellScopeMatch) throw new Error("the page is not wrapped in ShellScopeMatch");
  const body = (page.props as { children: ReactElement }).children;
  const children = (body.props as { children: ReactElement[] }).children;
  const list = children.find((child) => child?.type === PackingList);
  if (!list) throw new Error("PackingList not rendered");
  return list.props as PackingListProps;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.backend.value = "legacy";
});

describe("MemberPackingPage", () => {
  it("playaos: renders the PlayaOS packing list without the legacy client (ADR-103 swap)", async () => {
    mocks.backend.value = "playaos";
    const categories = [{ id: "Shelter", name: "Shelter", sort_order: 0 }];
    const items = [{ id: "c2hlbHRlcg", category_id: "Shelter", name: "Tent", status: "review", isCustom: false }];
    mocks.getList.mockResolvedValue({ categories, items, year: 2026 });
    mocks.requirePlayaosMember.mockResolvedValue({ domains: { memberPacking: { getList: mocks.getList } } });

    const page = (await MemberPackingPage()) as ReactElement;

    expect(packingListProps(page)).toMatchObject({ categories, items });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("legacy: reads the legacy session and redirects when signed out", async () => {
    mocks.createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) } });

    await expect(MemberPackingPage()).rejects.toThrow("redirect:/login");
    expect(mocks.requirePlayaosMember).not.toHaveBeenCalled();
  });
});
