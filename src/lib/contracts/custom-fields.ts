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

export type CustomFieldType =
  | "text"
  | "textarea"
  | "select"
  | "multiselect"
  | "boolean"
  | "date"
  | "url";

export interface CustomFieldDefinition {
  key: string;
  label: string;
  type: CustomFieldType;
  required?: boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  help?: string;
  showInDirectory?: boolean;
  showInApplicationReview?: boolean;
}

/** Stored value shape: key -> string | string[] | boolean | number (date as ISO string) */
export type CustomFieldsData = Record<string, string | string[] | boolean | number | null>;
