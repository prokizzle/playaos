import { expect, it } from "vitest";
import { buildApplicationPayload } from "./application-payload";
import { brcAnswersSchema, parseBrcBikeInterest, type BrcAnswers } from "./brc-answers";
const answers: BrcAnswers = {
  schemaVersion: 1,
  name: "Full Original Name",
  playaName: "Paddle",
  email: "EMAIL@Example.test",
  phone: "",
  city: "City",
  burnYears: "1-2",
  pickleballLevel: "3.5",
  housing: "own-rv",
  bikeInterest: false,
  contribution: "Contribution",
  notes: "Notes",
};
it("preserves original typed answers separately from truthful native projections", () => {
  const payload = buildApplicationPayload(answers, "key");
  expect(payload.custom_fields).toEqual({ brc: answers });
  expect(payload.first_name).toBe("Full");
  expect(payload.last_name).toBe("Original Name");
  expect(payload.email).toBe("email@example.test");
  expect(payload.shelter_type).toBe("bringing_rv");
  expect(payload.burning_man_before).toBe("yes");
  expect(payload).not.toHaveProperty("birthday");
  expect(payload).not.toHaveProperty("agrees_to_principles");
});
it("keeps unknown legacy answers distinct from an invented negative or consent", () => {
  const payload = buildApplicationPayload({ ...answers, name: "Mononym", burnYears: "", housing: "" }, "key");
  expect(payload.last_name).toBe("");
  expect(payload).not.toHaveProperty("burning_man_before");
  expect(payload).not.toHaveProperty("shelter_type");
});
it("validates versioned raw answers without silently filling missing fields", () => {
  expect(brcAnswersSchema.parse({ ...answers, name: "  Original  " }).name).toBe("  Original  ");
  expect(brcAnswersSchema.safeParse({ ...answers, bikeInterest: "false" }).success).toBe(false);
  expect(brcAnswersSchema.safeParse({ schemaVersion: 1, name: "Missing data" }).success).toBe(false);
});
it.each([
  ["yes", true],
  ["true", true],
  ["y", true],
  ["1", true],
  ["no", false],
  ["false", false],
  ["n", false],
  ["0", false],
  ["", null],
  ["   ", null],
  ["unknown", null],
] as const)("parses historical bike interest %s explicitly", (value, expected) => {
  expect(parseBrcBikeInterest(value)).toBe(expected);
});

it("projects principles consent only from a real explicit true acknowledgement", () => {
  expect(buildApplicationPayload({ ...answers, principlesConsent: true }, "key")).toMatchObject({
    agrees_to_principles: true,
    custom_fields: { brc: { principlesConsent: true } },
  });
  expect(buildApplicationPayload(answers, "key")).not.toHaveProperty("agrees_to_principles");
  expect(buildApplicationPayload({ ...answers, principlesConsent: false }, "key")).not.toHaveProperty(
    "agrees_to_principles",
  );
  expect(brcAnswersSchema.safeParse(answers).success).toBe(true);
  expect(brcAnswersSchema.safeParse({ ...answers, principlesConsent: true }).success).toBe(true);
});
