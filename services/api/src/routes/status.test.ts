import { expect, it, vi } from "vitest";

vi.mock("../lib/db", () => ({ checkDbConnection: vi.fn().mockResolvedValue(true) }));

import { status } from "./status";

it("retains API health", async () => {
  expect((await status.request("/")).status).toBe(200);
});
it("reports intentional BM retirement without a failing health probe", async () => {
  const response = await status.request("/bm-sync");
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({ status: "retired" });
});
