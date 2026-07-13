/**
 * Configurable custom fields (JSONB) for profiles and applications.
 * Field definitions are stored in camp_settings (profile_custom_field_definitions,
 * application_custom_field_definitions). See docs/PRD-configurable-custom-fields-jsonb.md.
 */

export const CUSTOM_FIELD_DEFINITION_KEYS = [
  "profile_custom_field_definitions",
  "application_custom_field_definitions",
] as const;

export type CustomFieldDefinitionKey = (typeof CUSTOM_FIELD_DEFINITION_KEYS)[number];

export type CustomFieldType = "text" | "textarea" | "select" | "multiselect" | "boolean" | "date" | "url";

export const CUSTOM_FIELD_TARGETS = [
  "custom",
  "profile.firstName",
  "profile.lastName",
  "profile.phone",
  "profile.emergencyContactName",
  "profile.emergencyContactPhone",
  "profile.dietaryRestrictions",
  "profile.tshirtSize",
  "campYear.transportMode",
] as const;

export type CustomFieldTarget = (typeof CUSTOM_FIELD_TARGETS)[number];

export const CUSTOM_FIELD_TRANSPORT_VALUES = [
  "personal_vehicle",
  "rv",
  "rideshare",
  "burner_bus",
  "burner_air",
  "private_plane",
  "other",
  "unsure",
] as const;

export interface CustomFieldDefinition {
  key: string;
  label: string;
  type: CustomFieldType;
  required?: boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  help?: string;
  visibleWhen?: { key: string; equals: string | string[] | boolean };
  target?: CustomFieldTarget;
  showInDirectory?: boolean;
  showInApplicationReview?: boolean;
}

/** Stored value shape: key -> string | string[] | boolean | number (date as ISO string) */
export type CustomFieldsData = Record<string, string | string[] | boolean | number | null>;

export function parseCustomFieldDefinitions(value: string | null | undefined): CustomFieldDefinition[] {
  if (!value) return [];

  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(isCustomFieldDefinition);
  } catch {
    return [];
  }
}

export function isCustomFieldVisible(definition: CustomFieldDefinition, values: CustomFieldsData): boolean {
  const condition = definition.visibleWhen;
  if (!condition) return true;

  const current = values[condition.key];
  const equals = condition.equals;
  if (Array.isArray(current)) {
    return Array.isArray(equals) ? current.some((value) => equals.includes(value)) : current.includes(String(equals));
  }
  return Array.isArray(equals) ? equals.includes(String(current)) : current === equals;
}

export function validateCustomFieldAnswers(
  definitions: CustomFieldDefinition[],
  answers: Record<string, unknown>,
): { values: CustomFieldsData; errors: string[] } {
  const values: CustomFieldsData = {};
  const errors: string[] = [];

  for (const definition of definitions) {
    if (!isCustomFieldVisible(definition, answers as CustomFieldsData)) {
      values[definition.key] = null;
      continue;
    }

    const value = answers[definition.key];
    const isEmpty = value == null || value === "" || (Array.isArray(value) && value.length === 0);
    if (definition.required && isEmpty) {
      errors.push(`${definition.label} is required.`);
      continue;
    }
    if (isEmpty) {
      values[definition.key] = null;
      continue;
    }

    if (definition.type === "multiselect") {
      if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
        errors.push(`${definition.label} must contain valid choices.`);
        continue;
      }
      if (definition.options && value.some((item) => !definition.options?.some((option) => option.value === item))) {
        errors.push(`${definition.label} contains an invalid choice.`);
        continue;
      }
      values[definition.key] = value;
      continue;
    }

    if (definition.type === "boolean") {
      if (typeof value !== "boolean") errors.push(`${definition.label} must be yes or no.`);
      else values[definition.key] = value;
      continue;
    }

    if (typeof value !== "string") {
      errors.push(`${definition.label} must be text.`);
      continue;
    }
    if (definition.type === "date" && !isValidDate(value)) {
      errors.push(`${definition.label} must be a valid date.`);
      continue;
    }
    if (definition.type === "url" && !isValidUrl(value)) {
      errors.push(`${definition.label} must be a valid URL.`);
      continue;
    }
    if (definition.options && !definition.options.some((option) => option.value === value)) {
      errors.push(`${definition.label} contains an invalid choice.`);
      continue;
    }
    values[definition.key] = value;
  }

  return { values, errors };
}

function isCustomFieldDefinition(value: unknown): value is CustomFieldDefinition {
  if (!value || typeof value !== "object") return false;
  const definition = value as Partial<CustomFieldDefinition>;
  const hasValidOptions =
    Array.isArray(definition.options) &&
    definition.options.length > 0 &&
    definition.options.every(
      (option) => option != null && typeof option.value === "string" && typeof option.label === "string",
    );
  return (
    typeof definition.key === "string" &&
    typeof definition.label === "string" &&
    ["text", "textarea", "select", "multiselect", "boolean", "date", "url"].includes(definition.type ?? "") &&
    (definition.target == null || CUSTOM_FIELD_TARGETS.includes(definition.target as CustomFieldTarget)) &&
    (definition.required == null || typeof definition.required === "boolean") &&
    (definition.options == null || hasValidOptions) &&
    ((definition.type !== "select" && definition.type !== "multiselect") || hasValidOptions) &&
    (definition.visibleWhen == null || isValidVisibilityCondition(definition.visibleWhen))
  );
}

function isValidVisibilityCondition(value: unknown): value is NonNullable<CustomFieldDefinition["visibleWhen"]> {
  if (!value || typeof value !== "object") return false;
  const condition = value as { key?: unknown; equals?: unknown };
  return (
    typeof condition.key === "string" &&
    (typeof condition.equals === "string" ||
      typeof condition.equals === "boolean" ||
      (Array.isArray(condition.equals) && condition.equals.every((item) => typeof item === "string")))
  );
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
