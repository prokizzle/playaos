import { vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { invalidate } from "@/lib/cache";

describe("lib/cache barrel", () => {
  it("exports invalidate with expected methods", () => {
    expect(invalidate).toBeDefined();
    expect(typeof invalidate.memberProfile).toBe("function");
    expect(typeof invalidate.adminProfiles).toBe("function");
  });
});
