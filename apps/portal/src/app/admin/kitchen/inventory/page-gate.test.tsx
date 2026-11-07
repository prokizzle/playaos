import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Kitchen inventory is operations-only, like the Kitchen nav entry. The page redirects a caller
 * without the operations role, and its inline server actions (POST endpoints callable on their own)
 * re-check the role before any write. Inventory is org-level stock: it has no event scope, and a
 * created item gets no explicit year, so the column default applies rather than the server clock.
 */

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockRequireEventFeature: vi.fn(),
  mockInsertValues: vi.fn(),
  mockUpdateSet: vi.fn(),
  mockDeleteWhere: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireAdminContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.mockHasAdminRole }));
vi.mock("@/lib/event-features", () => ({ requireEventFeature: h.mockRequireEventFeature }));
vi.mock("@playa-os/portal-data/contracts", () => ({ requireUUID: vi.fn() }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminInventory: vi.fn(), adminKitchen: vi.fn() } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/db/schema", () => ({
  inventoryItems: { id: "id", orgId: "org_id", category: "category", locationId: "location_id", name: "name" },
  inventoryLocations: { id: "id", orgId: "org_id", sortOrder: "sort_order", name: "name" },
}));

const ROWS = [{ id: "inv-1", name: "Pot", quantityOnHand: 1, quantityNeeded: 0 }];

vi.mock("@playa-os/db/client", () => {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    orderBy: async () => ROWS,
  };
  return {
    dbAdmin: {
      select: () => chain,
      insert: () => ({ values: async (values: unknown) => h.mockInsertValues(values) }),
      update: () => ({
        set: (values: unknown) => {
          h.mockUpdateSet(values);
          return { where: async () => undefined };
        },
      }),
      delete: () => ({ where: async (condition: unknown) => h.mockDeleteWhere(condition) }),
    },
  };
});

vi.mock("../../inventory/inventory-item-form", () => ({
  InventoryItemForm: function InventoryItemForm() {
    return null;
  },
}));
vi.mock("../../inventory/inventory-table-row", () => ({
  InventoryTableRow: function InventoryTableRow() {
    return null;
  },
}));

const { default: Page } = await import("./page");
const { InventoryItemForm } = await import("../../inventory/inventory-item-form");
const { InventoryTableRow } = await import("../../inventory/inventory-table-row");

type FormAction = (formData: FormData) => Promise<{ error?: string }>;

function findProps(node: unknown, type: unknown): Record<string, unknown> | undefined {
  if (node == null || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findProps(child, type);
      if (found) return found;
    }
    return undefined;
  }
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (el.type === type) return el.props;
  return findProps(el.props?.children, type);
}

async function renderActions() {
  const tree = await Page({ searchParams: Promise.resolve({}) });
  const form = findProps(tree, InventoryItemForm);
  const row = findProps(tree, InventoryTableRow);
  return {
    create: form?.createAction as FormAction,
    update: row?.updateAction as FormAction,
    remove: row?.deleteAction as FormAction,
  };
}

function itemForm(): FormData {
  const fd = new FormData();
  fd.set("itemId", "inv-1");
  fd.set("name", "Pot");
  fd.set("locationId", "loc-1");
  return fd;
}

describe("kitchen inventory operations gate", () => {
  beforeEach(() => {
    for (const mock of Object.values(h)) mock.mockReset();
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.mockHasAdminRole.mockResolvedValue(true);
    h.mockRequireEventFeature.mockResolvedValue(undefined);
  });

  it("redirects a caller without the operations role before reading inventory", async () => {
    h.mockHasAdminRole.mockResolvedValue(false);

    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT /admin");
    expect(h.mockHasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.mockRequireEventFeature).not.toHaveBeenCalled();
  });

  it("lets an operations admin create an item, with no explicit year", async () => {
    const { create } = await renderActions();

    await expect(create(itemForm())).resolves.toEqual({});
    expect(h.mockInsertValues).toHaveBeenCalledTimes(1);
    const values = h.mockInsertValues.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values).toMatchObject({ name: "Pot", category: "kitchen", orgId: "org-1" });
    expect(values).not.toHaveProperty("year");
  });

  it.each(["create", "update", "remove"] as const)(
    "%s rejects a caller who lost the operations role, before any write",
    async (name) => {
      const actions = await renderActions();
      h.mockHasAdminRole.mockResolvedValue(false);

      await expect(actions[name](itemForm())).rejects.toThrow("Operations role required.");
      expect(h.mockInsertValues).not.toHaveBeenCalled();
      expect(h.mockUpdateSet).not.toHaveBeenCalled();
      expect(h.mockDeleteWhere).not.toHaveBeenCalled();
    },
  );

  it("re-checks requireAdminContext in each action, before the role check", async () => {
    const { update } = await renderActions();
    h.mockRequireAdminContext.mockReset();
    h.mockHasAdminRole.mockReset();
    h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

    await expect(update(itemForm())).rejects.toThrow("Forbidden");
    expect(h.mockHasAdminRole).not.toHaveBeenCalled();
    expect(h.mockUpdateSet).not.toHaveBeenCalled();
  });
});
