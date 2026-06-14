import { describe, expect, it } from "vitest";

import { getEmailTemplateVariables } from "./email-template-variables";

describe("getEmailTemplateVariables", () => {
  it("returns configured variables for known template keys", () => {
    expect(getEmailTemplateVariables("payment_received")).toEqual([
      "member_name",
      "camp_name",
      "amount",
      "payment_date",
    ]);
  });

  it("returns an empty list for unknown template keys", () => {
    expect(getEmailTemplateVariables("missing")).toEqual([]);
  });

  it("returns a defensive copy so callers cannot mutate the internal array", () => {
    const variables = getEmailTemplateVariables("member_approved");
    variables.push("injected");
    expect(getEmailTemplateVariables("member_approved")).toEqual(["member_name", "camp_name", "portal_url"]);
  });
});
