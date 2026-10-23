import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";

import { SupportRequestEmail } from "./support-request";

describe("SupportRequestEmail", () => {
  it("renders required and optional support request details", async () => {
    const html = await render(
      SupportRequestEmail({
        name: "Ada Lovelace",
        email: "ada@example.com",
        topic: "Other",
        message: "The app will not open my profile.",
        device: "iPhone 15",
        appVersion: "1.2.3",
        submittedAt: "2026-05-11T03:00:00.000Z",
      }),
    );

    expect(html).toContain("New Support Request");
    expect(html).toContain("Ada Lovelace");
    expect(html).toContain("ada@example.com");
    expect(html).toContain("Other");
    expect(html).toContain("The app will not open my profile.");
    expect(html).toContain("iPhone 15");
    expect(html).toContain("1.2.3");
    expect(html).toContain("2026-05-11T03:00:00.000Z");
  });

  it("omits optional device fields when not provided", async () => {
    const html = await render(
      SupportRequestEmail({
        name: "Ada Lovelace",
        email: "ada@example.com",
        topic: "Other",
        message: "The app will not open my profile.",
        submittedAt: "2026-05-11T03:00:00.000Z",
      }),
    );

    expect(html).not.toContain("Device:");
    expect(html).not.toContain("App version:");
  });

  it("preserves line breaks in the support message", async () => {
    const html = await render(
      SupportRequestEmail({
        name: "Ada Lovelace",
        email: "ada@example.com",
        topic: "Other",
        message: "First line\nSecond line",
        submittedAt: "2026-05-11T03:00:00.000Z",
      }),
    );

    expect(html).toContain("First line");
    expect(html).toContain("<br");
    expect(html).toContain("Second line");
  });
});
