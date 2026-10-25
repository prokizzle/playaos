import "server-only";
import type { ApplicationCreatePayload } from "@playaos/api-client";
import type { BrcAnswers } from "./brc-answers";

const HOUSING_TO_SHELTER: Record<string, ApplicationCreatePayload["shelter_type"]> = {
  "own-rv": "bringing_rv",
  tent: "shiftpod_tent",
  "shared-rv": "joining_rv",
};

/** Project only collected answers; retain the original complete answers separately. */
export function buildApplicationPayload(answers: BrcAnswers, submissionId: string): ApplicationCreatePayload {
  const name = answers.name.trim();
  const separator = name.search(/\s+/);
  const firstName = separator < 0 ? name : name.slice(0, separator);
  const lastName = separator < 0 ? "" : name.slice(separator).trim();
  const knownBurnYears = ["0", "1-2", "3-5", "6-10", "10+"].includes(answers.burnYears);
  const everBurned = answers.burnYears !== "0" && answers.burnYears !== "";
  return {
    submission_id: submissionId,
    ...(answers.principlesConsent === true ? { agrees_to_principles: true as const } : {}),
    first_name: firstName,
    last_name: lastName,
    email: answers.email.trim().toLowerCase(),
    ...(answers.phone.trim() ? { phone: answers.phone.trim() } : {}),
    hometown: answers.city.trim(),
    ...(knownBurnYears ? { burning_man_before: everBurned ? ("yes" as const) : ("no" as const) } : {}),
    ...(everBurned ? { burning_man_years: answers.burnYears } : {}),
    ...(HOUSING_TO_SHELTER[answers.housing] ? { shelter_type: HOUSING_TO_SHELTER[answers.housing] } : {}),
    custom_fields: { brc: { ...answers } },
  };
}
