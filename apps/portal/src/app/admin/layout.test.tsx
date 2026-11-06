import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { describe, expect, it, vi } from "vitest";

const redirectMock = vi.hoisted(() =>
  vi.fn((href: string) => {
    throw new Error(`redirect:${href}`);
  }),
);
const requireAdminContextMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: requireAdminContextMock,
}));

vi.mock("@/components/admin-nav", () => ({
  AdminNav: () => null,
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findFirst: vi.fn().mockResolvedValue({ name: "Ada", firstName: "Ada", lastName: "L", email: "a@x.test" }),
      },
      organizations: { findFirst: vi.fn().mockResolvedValue({ name: "Camp" }) },
    },
  },
}));

vi.mock("@/lib/request-event-context", () => ({
  adminEventOperation: () => "manage",
  getRequestEventContext: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/event-features", () => ({
  getRequestEventFeatures: vi.fn().mockResolvedValue({}),
}));

vi.mock("./admin-providers", () => ({
  AdminProviders: ({ children }: { children: React.ReactNode }) => children,
}));

import { EventContextRouteRefresh } from "@/components/event-context-route-refresh";

import AdminLayout from "./layout";

/** Depth-first search of a rendered element tree for an element of `type`. */
function containsElement(node: unknown, type: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((child) => containsElement(child, type));
  const element = node as { type?: unknown; props?: { children?: unknown } };
  return element.type === type || containsElement(element.props?.children, type);
}

describe("AdminLayout", () => {
  it("redirects signed-in users without a camp profile to no-access", async () => {
    requireAdminContextMock.mockRejectedValueOnce(AuthError.profileNotFound());

    await expect(AdminLayout({ children: <div /> })).rejects.toThrow("redirect:/no-access");

    expect(redirectMock).toHaveBeenCalledWith("/no-access");
  });

  it("mounts the event-context route refresh so soft navigation re-renders the event-scoped nav", async () => {
    requireAdminContextMock.mockResolvedValueOnce({ orgId: "org-1", profileId: "p-1", role: "admin" });

    const tree = await AdminLayout({ children: <div /> });

    expect(containsElement(tree, EventContextRouteRefresh)).toBe(true);
  });
});
