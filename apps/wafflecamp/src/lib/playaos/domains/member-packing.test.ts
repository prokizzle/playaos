import type { PackingItem, PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { ValidationError } from "@/lib/errors/errors";

import { buildMemberPackingDomain, decodePackingItemId, encodePackingItemId } from "./member-packing";

function item(overrides: Partial<PackingItem>): PackingItem {
  return {
    slug: "shelter/rebar-caps",
    category: "Shelter",
    name: "Rebar caps",
    notes: null,
    shelters: [],
    qty: null,
    unit: null,
    source: null,
    contested: null,
    sortOrder: 0,
    layer: "global",
    status: null,
    memberNotes: null,
    containerId: null,
    containerName: null,
    ...overrides,
  };
}

function fakeClient() {
  const packing = {
    list: vi.fn(),
    setStatus: vi.fn().mockResolvedValue({ ok: true }),
    personalItems: {
      create: vi.fn().mockResolvedValue({ id: "11111111-1111-1111-1111-111111111111" }),
      remove: vi.fn().mockResolvedValue({ ok: true }),
    },
  };
  const domain = buildMemberPackingDomain(() => ({ packing }) as unknown as PlayaOSClient);
  return { packing, domain };
}

describe("packing item ids", () => {
  it("round-trips slugs, including ones with a slash, through a path-safe id", () => {
    const id = encodePackingItemId("shelter/rebar-caps");
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodePackingItemId(id)).toBe("shelter/rebar-caps");
  });

  it("rejects ids that are not ones it issued", () => {
    expect(() => decodePackingItemId("not/base64")).toThrow(ValidationError);
    expect(() => decodePackingItemId("")).toThrow(ValidationError);
  });
});

describe("member packing domain (PlayaOS)", () => {
  it("maps the resolved list into the page shape, with categories in list order", async () => {
    const { packing, domain } = fakeClient();
    packing.list.mockResolvedValue({
      year: 2026,
      items: [
        item({ slug: "shelter/rebar-caps", category: "Shelter", sortOrder: 1, status: "have", notes: "Bring 20" }),
        item({ slug: "camp:abc", category: "Kitchen", name: "Spatula", sortOrder: 2, layer: "camp" }),
        item({ slug: "me:xyz", category: "Shelter", name: "Pillow", sortOrder: 3, layer: "personal", status: "need" }),
      ],
    });

    const list = await domain.getList();

    expect(list.year).toBe(2026);
    expect(list.categories).toEqual([
      { id: "Shelter", name: "Shelter", sort_order: 0 },
      { id: "Kitchen", name: "Kitchen", sort_order: 1 },
    ]);
    expect(list.items).toEqual([
      {
        id: encodePackingItemId("shelter/rebar-caps"),
        category_id: "Shelter",
        name: "Rebar caps",
        priority: null,
        notes: "Bring 20",
        sort_order: 1,
        status: "have",
        memberNotes: null,
        isCustom: false,
      },
      expect.objectContaining({ id: encodePackingItemId("camp:abc"), status: "review", isCustom: false }),
      expect.objectContaining({ id: encodePackingItemId("me:xyz"), status: "need", isCustom: true }),
    ]);
  });

  it("sets status by slug", async () => {
    const { packing, domain } = fakeClient();
    await domain.setStatus(encodePackingItemId("shelter/rebar-caps"), "packed");
    expect(packing.setStatus).toHaveBeenCalledWith({ slug: "shelter/rebar-caps", status: "packed" });
  });

  it("passes an explicit captured year for bound offline statuses", async () => {
    const { packing, domain } = fakeClient();
    await domain.setStatus(encodePackingItemId("shelter/rebar-caps"), "packed", 2025);
    expect(packing.setStatus).toHaveBeenCalledWith({ slug: "shelter/rebar-caps", status: "packed", year: 2025 });
  });

  // #2509 review r4560677994 / r4560678023: the selection is a pair; an undated event with no
  // camp-year mapping needs its year, so list and status send the scope exactly as given.
  it("sends an undated event's selected year with the list and the status write", async () => {
    const { packing, domain } = fakeClient();
    packing.list.mockResolvedValue({ year: 2031, items: [] });
    const PAIR = { eventId: "11111111-1111-4111-8111-111111111111", year: 2031 };
    await domain.getList(PAIR);
    await domain.setStatus(encodePackingItemId("shelter/rebar-caps"), "packed", undefined, PAIR);
    expect(packing.list).toHaveBeenCalledWith(PAIR);
    expect(packing.setStatus).toHaveBeenCalledWith({ slug: "shelter/rebar-caps", status: "packed", ...PAIR });
  });

  it("without a scope lists the server's default and sends no event fields, as on main", async () => {
    const { packing, domain } = fakeClient();
    packing.list.mockResolvedValue({ year: 2026, items: [] });
    await domain.getList(undefined);
    expect(packing.list).toHaveBeenCalledWith(undefined);
  });

  it("refuses the legacy-only review status", async () => {
    const { packing, domain } = fakeClient();
    await expect(domain.setStatus(encodePackingItemId("shelter/rebar-caps"), "review")).rejects.toThrow(
      ValidationError,
    );
    expect(packing.setStatus).not.toHaveBeenCalled();
  });

  it("adds a personal item and returns its opaque id", async () => {
    const { packing, domain } = fakeClient();
    const { id } = await domain.addPersonalItem({ name: "Pillow", category: "Shelter", notes: null });
    expect(packing.personalItems.create).toHaveBeenCalledWith({ name: "Pillow", category: "Shelter", notes: null });
    expect(decodePackingItemId(id)).toBe("me:11111111-1111-1111-1111-111111111111");
  });

  it("removes only the member's own items", async () => {
    const { packing, domain } = fakeClient();
    await domain.removePersonalItem(encodePackingItemId("me:abc"));
    expect(packing.personalItems.remove).toHaveBeenCalledWith("abc");

    await expect(domain.removePersonalItem(encodePackingItemId("shelter/rebar-caps"))).rejects.toThrow(ValidationError);
    expect(packing.personalItems.remove).toHaveBeenCalledTimes(1);
  });
});
