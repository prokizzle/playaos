import { beforeEach, describe, expect, it, vi } from "vitest";

const mockUpdateReturning = vi.fn();

vi.mock("../client", () => ({
  db: {
    update: () => ({ set: () => ({ where: () => ({ returning: () => mockUpdateReturning() }) }) }),
  },
}));

import { updateApplicationStatus } from "./applications";

describe("updateApplicationStatus", () => {
  beforeEach(() => {
    mockUpdateReturning.mockReset();
  });

  it("returns updated application when the row exists in this org", async () => {
    mockUpdateReturning.mockResolvedValueOnce([{ id: "app-1", status: "approved" }]);

    const result = await updateApplicationStatus("org-1", "app-1", "approved");

    expect(result).toEqual({ id: "app-1", status: "approved" });
  });

  it("throws when the application doesn't exist in this org", async () => {
    mockUpdateReturning.mockResolvedValueOnce([]);

    await expect(updateApplicationStatus("org-1", "missing", "approved")).rejects.toThrow("Application not found");
  });
});
