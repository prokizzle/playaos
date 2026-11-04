import { describe, expect, it } from "vitest";

import { ActionError } from "@/lib/errors/errors";

import { photoApiError } from "./photo-api-error";

describe("photoApiError", () => {
  it("maps VALIDATION to 400 preserving the message (event-selection guidance)", async () => {
    const handled = photoApiError(new ActionError("Select an event to export photos for.", "VALIDATION"));
    expect(handled?.status).toBe(400);
    await expect(handled?.json()).resolves.toMatchObject({ error: "Select an event to export photos for." });
  });

  it("keeps the existing mappings and ignores unknown errors", async () => {
    expect(photoApiError(new ActionError("no", "FORBIDDEN"))?.status).toBe(403);
    expect(photoApiError(new ActionError("no", "NOT_FOUND"))?.status).toBe(404);
    expect(photoApiError(new ActionError("no", "CONFLICT"))?.status).toBe(409);
    expect(photoApiError(new Error("boom"))).toBeNull();
  });
});
