import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ require: vi.fn(), list: vi.fn() }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: mocks.require }));

import { GET } from "./route";

it("pins inbox data to the verified member id", async () => {
  mocks.require.mockResolvedValue({ member: { id: "m1" }, domains: { communications: { listInbox: mocks.list } } });
  mocks.list.mockResolvedValue([{ id: "n1", title: "Hi" }]);
  expect(await (await GET()).json()).toEqual([{ id: "n1", title: "Hi" }]);
  expect(mocks.list).toHaveBeenCalledWith("m1");
});
