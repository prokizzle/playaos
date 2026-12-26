import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ values: vi.fn() }));
vi.mock("@playa-os/db", () => ({ buildPublicRlsToken: vi.fn().mockReturnValue("token") }));
vi.mock("@playa-os/db/client", () => ({
  dbRls: { rls: (_token: unknown, fn: (tx: unknown) => unknown) => fn({ insert: () => ({ values: m.values }) }) },
}));

const { createShelterShareListing } = await import("./share-listing");

const input = { supabaseUserId: "sb-1", shelterType: "tent", name: "Dome", maxOccupants: 2 };
beforeEach(() => {
  vi.stubEnv("CAMP_LIST_URL", "https://camp-list.example.com/");
  m.values.mockReset();
  m.values.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it("returns a share URL and reply address on the configured Camp List host", async () => {
  const url = await createShelterShareListing(input);
  expect(url).toMatch(/^https:\/\/camp-list\.example\.com\/housing\/[0-9a-f-]{36}$/);
  const id = url?.split("/").pop();
  expect(m.values).toHaveBeenCalledWith(expect.objectContaining({ replyEmail: `reply-${id}@camp-list.example.com` }));
});

it("creates no listing and returns null when CAMP_LIST_URL is unset", async () => {
  vi.stubEnv("CAMP_LIST_URL", undefined);
  await expect(createShelterShareListing(input)).resolves.toBeNull();
  expect(m.values).not.toHaveBeenCalled();
});

it("stores the asking price in whole dollars, as the marketplace renders it", async () => {
  await createShelterShareListing({ ...input, askingPrice: 499.6 });
  expect(m.values).toHaveBeenCalledWith(expect.objectContaining({ price: 500 }));
});

it("stores no price when none is asked", async () => {
  await createShelterShareListing({ ...input, askingPrice: null });
  expect(m.values).toHaveBeenCalledWith(expect.objectContaining({ price: null }));
});
