import { dbAdmin } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import {
  CUSTOM_FIELD_TARGETS,
  CUSTOM_FIELD_TRANSPORT_VALUES,
  type CustomFieldDefinition,
  parseCustomFieldDefinitions,
} from "@playa-os/portal-data/contracts/custom-fields";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";

const QUESTIONNAIRE_KEY = "profile_custom_field_definitions";

export async function getProfileQuestionnaireDefinitions(orgId: string): Promise<CustomFieldDefinition[]> {
  const setting = await dbAdmin.query.campSettings.findFirst({
    where: and(eq(campSettings.orgId, orgId), eq(campSettings.key, QUESTIONNAIRE_KEY)),
    columns: { value: true },
  });
  return parseCustomFieldDefinitions(setting?.value);
}

export async function setProfileQuestionnaireDefinitions(
  orgId: string,
  definitions: CustomFieldDefinition[],
): Promise<void> {
  const parsedDefinitions = parseCustomFieldDefinitions(JSON.stringify(definitions));
  if (parsedDefinitions.length !== definitions.length) throw new ValidationError("Invalid questionnaire definition.");

  const keys = new Set<string>();
  for (const definition of parsedDefinitions) {
    if (keys.has(definition.key)) throw new ValidationError(`Duplicate questionnaire key: ${definition.key}`);
    if (definition.target && !CUSTOM_FIELD_TARGETS.includes(definition.target)) {
      throw new ValidationError(`Unsupported questionnaire target: ${definition.target}`);
    }
    validateTargetCompatibility(definition);
    keys.add(definition.key);
  }

  await dbAdmin
    .insert(campSettings)
    .values({
      orgId,
      key: QUESTIONNAIRE_KEY,
      value: JSON.stringify(parsedDefinitions),
      description: "Member onboarding questionnaire",
    })
    .onConflictDoUpdate({
      target: [campSettings.orgId, campSettings.key],
      set: { value: JSON.stringify(parsedDefinitions), description: "Member onboarding questionnaire" },
    });
}

function validateTargetCompatibility(definition: CustomFieldDefinition): void {
  if (!definition.target || definition.target === "custom") return;

  if (definition.target === "profile.dietaryRestrictions") {
    if (definition.type !== "multiselect") {
      throw new ValidationError(`${definition.label} must be a multiselect to map to dietary restrictions.`);
    }
    return;
  }

  if (definition.target === "campYear.transportMode") {
    if (definition.type !== "select" || !definition.options?.length) {
      throw new ValidationError(`${definition.label} must be a select with options to map to transport.`);
    }
    if (
      definition.options?.some(
        (option) =>
          !CUSTOM_FIELD_TRANSPORT_VALUES.includes(option.value as (typeof CUSTOM_FIELD_TRANSPORT_VALUES)[number]),
      )
    ) {
      throw new ValidationError(`${definition.label} contains an unsupported transport option.`);
    }
    return;
  }

  if (["boolean", "multiselect"].includes(definition.type)) {
    throw new ValidationError(`${definition.label} must be a scalar field for its profile mapping.`);
  }
}
