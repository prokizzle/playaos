import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createEvent: vi.fn(), createContact: vi.fn() }));

vi.mock("@getbrevo/brevo", () => ({
  BrevoClient: class {
    event = { createEvent: mocks.createEvent };
    contacts = { createContact: mocks.createContact };
  },
}));

import { brevoDestination, sendBrevoEvent } from "./brevo";

describe("Brevo demo-mode suppression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.BREVO_API_KEY = "test-key";
    delete process.env.PLAYAOS_DEMO_MODE;
  });

  it("does not send automation events in demo mode", () => {
    process.env.PLAYAOS_DEMO_MODE = "1";
    sendBrevoEvent("volunteer@example.test", "member_approved");
    expect(mocks.createEvent).not.toHaveBeenCalled();
  });

  it("does not upsert contacts in demo mode", async () => {
    process.env.PLAYAOS_DEMO_MODE = "1";
    await brevoDestination.identify("profile-1", { email: "volunteer@example.test" });
    expect(mocks.createContact).not.toHaveBeenCalled();
  });
});
