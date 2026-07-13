import { describe, expect, it } from "vitest";

import {
  type CustomFieldDefinition,
  isCustomFieldVisible,
  parseCustomFieldDefinitions,
  validateCustomFieldAnswers,
} from "./custom-fields";

const definitions: CustomFieldDefinition[] = [
  {
    key: "shelter",
    label: "Shelter",
    type: "select",
    required: true,
    options: [
      { value: "rv", label: "RV" },
      { value: "tent", label: "Tent" },
    ],
  },
  {
    key: "rv_length",
    label: "RV length",
    type: "text",
    required: true,
    visibleWhen: { key: "shelter", equals: "rv" },
  },
  {
    key: "commitments",
    label: "Commitments",
    type: "multiselect",
    required: true,
    options: [{ value: "shift", label: "Camp shift" }],
  },
  {
    key: "needs_vehicle",
    label: "Needs vehicle",
    type: "boolean",
    visibleWhen: { key: "commitments", equals: "shift" },
  },
];

describe("custom field contracts", () => {
  it("parses only valid definition entries", () => {
    expect(
      parseCustomFieldDefinitions(
        JSON.stringify([
          ...definitions,
          { key: "invalid" },
          { ...definitions[0], visibleWhen: { key: 42 } },
          { key: "missing_options", label: "Missing options", type: "select" },
        ]),
      ),
    ).toEqual(definitions);
    expect(parseCustomFieldDefinitions("not json")).toEqual([]);
  });

  it("evaluates conditional definitions", () => {
    expect(isCustomFieldVisible(definitions[1], { shelter: "rv" })).toBe(true);
    expect(isCustomFieldVisible(definitions[1], { shelter: "tent" })).toBe(false);
    expect(isCustomFieldVisible(definitions[3], { commitments: ["shift", "other"] })).toBe(true);
  });

  it("requires visible answers and rejects invalid options", () => {
    expect(validateCustomFieldAnswers(definitions, { shelter: "rv", commitments: [] }).errors).toEqual([
      "RV length is required.",
      "Commitments is required.",
    ]);
    expect(validateCustomFieldAnswers(definitions, { shelter: "tent", commitments: ["unknown"] }).errors).toEqual([
      "Commitments contains an invalid choice.",
    ]);
    expect(
      validateCustomFieldAnswers([{ key: "date", label: "Date", type: "date" }], { date: "not-a-date" }).errors,
    ).toEqual(["Date must be a valid date."]);
    expect(
      validateCustomFieldAnswers([{ key: "notes", label: "Notes", type: "textarea" }], { notes: "" }).values,
    ).toEqual({
      notes: null,
    });
  });
});
