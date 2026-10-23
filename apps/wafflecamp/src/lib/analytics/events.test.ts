import { describe, expect, it } from "vitest";

import { EVENTS, profileTraits } from "@/lib/analytics/events";

describe("EVENTS", () => {
  it("exposes stable event names", () => {
    expect(EVENTS.APPLICATION_SUBMITTED).toBe("Application Submitted");
    expect(EVENTS.BROADCAST_SENT).toBe("Broadcast Sent");
    expect(EVENTS.PAYMENT_RECEIVED).toBe("Payment Received");
  });
});

describe("profileTraits", () => {
  it("maps known db keys to analytics trait keys", () => {
    const traits = profileTraits({
      email: "member@example.com",
      first_name: "Waffle",
      last_name: "Camper",
      role: "member",
      status: "active",
      home_city: "Reno",
      year_joined: 2022,
      email_marketing_opt_in: true,
      selected_dues_tier: "full",
    });

    expect(traits).toEqual({
      email: "member@example.com",
      firstName: "Waffle",
      lastName: "Camper",
      role: "member",
      status: "active",
      homeCity: "Reno",
      yearJoined: 2022,
      emailMarketingOptIn: true,
      selectedDuesTier: "full",
    });
  });

  it("skips unknown, null, and undefined fields", () => {
    const traits = profileTraits({
      email: null,
      first_name: undefined,
      custom: "ignored",
      referral_code: "ABC123",
    });

    expect(traits).toEqual({
      referralCode: "ABC123",
    });
  });
});
