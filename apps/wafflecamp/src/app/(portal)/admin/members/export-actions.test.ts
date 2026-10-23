import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ admin: vi.fn(), export: vi.fn(), legacy: vi.fn() }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosAdmin: mocks.admin }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mocks.legacy }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { exportMembersForResend } from "./export-actions";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("PLAYAOS_BACKEND__MEMBERS", "playaos");
  mocks.admin.mockResolvedValue({ members: { adminExport: mocks.export } });
});
afterEach(() => vi.unstubAllEnvs());
it("preserves UTF-8 BOM, column order, CSV escaping, and API dues/attendance flags", async () => {
  mocks.export.mockResolvedValue({
    data: [
      {
        email: "ada@example.com",
        firstName: "Ada, Countess",
        lastName: "Lovelace",
        hasPaidBaseDues: true,
        hasPaidRvDues: false,
        ownsRvShelter: true,
        shelterType: "rv",
        status: "active",
        role: "member",
        isAttending: false,
      },
    ],
  });
  const result = await exportMembersForResend();
  expect(result).toMatchObject({ success: true });
  if (result.success) {
    expect(result.data.startsWith("\uFEFFemail,first_name,last_name,")).toBe(true);
    expect(result.data).toContain(
      'ada@example.com,"Ada, Countess",Lovelace,false,true,false,true,rv,active,member,false\n',
    );
  }
  expect(mocks.legacy).not.toHaveBeenCalled();
});
it("returns API failures without exporting stale legacy member data", async () => {
  mocks.export.mockRejectedValue(new Error("upstream failed"));
  expect(await exportMembersForResend()).toMatchObject({ success: false });
  expect(mocks.legacy).not.toHaveBeenCalled();
});
