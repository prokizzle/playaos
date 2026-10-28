import {
  isDimensionedType,
  isRvType,
  OCCUPANCY_CONSTRAINTS,
  RV_LENGTH_CONSTRAINTS,
  SHELTER_DIMENSION_CONSTRAINTS,
  type ShelterType,
  VALID_RV_AMPERAGES,
} from '@/types/shelter';

/** Raw form values as held by the create-shelter screen — every numeric field is a text input. */
export interface ShelterFormValues {
  shelterType: ShelterType | '';
  maxOccupants: string;
  rvLengthFt: string;
  rvAmperage: string;
  shelterLengthFt: string;
  shelterWidthFt: string;
  shelterHeightFt: string;
  shelterDescription: string;
}

export type ShelterFormErrors = Partial<Record<keyof ShelterFormValues, string>>;

export const EMPTY_SHELTER_FORM: ShelterFormValues = {
  shelterType: '',
  maxOccupants: '1',
  rvLengthFt: '',
  rvAmperage: '',
  shelterLengthFt: '',
  shelterWidthFt: '',
  shelterHeightFt: '',
  shelterDescription: '',
};

/** Digits only, with optional surrounding whitespace. */
const WHOLE_NUMBER_PATTERN = /^\d+$/;

/**
 * Parse a whole number, returning undefined for anything that is not purely
 * digits.
 *
 * Deliberately stricter than `Number.parseInt`, which stops at the first
 * non-numeric character and would silently accept "10ft" as 10, "10.5" as 10
 * and "10,5" as 10. This helper gates both validation and payload building, so
 * a lenient parse would let a coerced value reach the server.
 */
export function parseIntSafe(value: string): number | undefined {
  const trimmed = value.trim();
  if (!WHOLE_NUMBER_PATTERN.test(trimmed)) return undefined;

  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

/**
 * Validate a required whole number within an inclusive range.
 * `label` leads each message, e.g. "Length is required."
 */
function validateRequiredRange(
  raw: string,
  label: string,
  min: number,
  max: number,
): string | undefined {
  if (!raw.trim()) return `${label} is required.`;

  const parsed = parseIntSafe(raw);
  if (parsed === undefined) return `${label} must be a whole number.`;
  if (parsed < min || parsed > max) return `${label} must be between ${min} and ${max} feet.`;

  return undefined;
}

function validateDimensions(values: ShelterFormValues, errors: ShelterFormErrors): void {
  const { min, max } = SHELTER_DIMENSION_CONSTRAINTS;

  const length = validateRequiredRange(values.shelterLengthFt, 'Length', min, max);
  if (length) errors.shelterLengthFt = length;

  const width = validateRequiredRange(values.shelterWidthFt, 'Width', min, max);
  if (width) errors.shelterWidthFt = width;

  const height = validateRequiredRange(values.shelterHeightFt, 'Height', min, max);
  if (height) errors.shelterHeightFt = height;
}

function validateRvFields(values: ShelterFormValues, errors: ShelterFormErrors): void {
  const amperage = parseIntSafe(values.rvAmperage);
  if (amperage === undefined) {
    errors.rvAmperage = 'Amperage is required.';
  } else if (!VALID_RV_AMPERAGES.includes(amperage as (typeof VALID_RV_AMPERAGES)[number])) {
    errors.rvAmperage = `Amperage must be ${VALID_RV_AMPERAGES.join(' or ')}.`;
  }

  // RV length stays optional, but must be in range when supplied.
  if (values.rvLengthFt.trim()) {
    const { min, max } = RV_LENGTH_CONSTRAINTS;
    const parsed = parseIntSafe(values.rvLengthFt);
    if (parsed === undefined) {
      errors.rvLengthFt = 'RV length must be a whole number.';
    } else if (parsed < min || parsed > max) {
      errors.rvLengthFt = `RV length must be between ${min} and ${max} feet.`;
    }
  }
}

function validateMaxOccupants(values: ShelterFormValues, errors: ShelterFormErrors): void {
  const { min, max } = OCCUPANCY_CONSTRAINTS;
  const parsed = parseIntSafe(values.maxOccupants);

  if (parsed === undefined) {
    errors.maxOccupants = 'Max occupants must be a whole number.';
  } else if (parsed < min) {
    errors.maxOccupants = `Max occupants must be at least ${min}.`;
  } else if (parsed > max) {
    errors.maxOccupants = `Max occupants cannot exceed ${max}.`;
  }
}

/**
 * Validate the create-shelter form against the admin app's shelter contract.
 *
 * The server rejects incomplete payloads with raw contract text
 * ("Length is required for this shelter type"), so these rules must mirror
 * `waffles-admin-app/src/lib/contracts/shelters.ts`.
 *
 * Returns an empty object when the form is submittable.
 */
export function validateShelterForm(values: ShelterFormValues): ShelterFormErrors {
  const errors: ShelterFormErrors = {};

  if (!values.shelterType) {
    errors.shelterType = 'Select a shelter type.';
    return errors;
  }

  if (isDimensionedType(values.shelterType)) {
    validateDimensions(values, errors);
  }

  if (isRvType(values.shelterType)) {
    validateRvFields(values, errors);
  }

  // Server rule: assertShelterDescriptionIfOther — an "other" shelter must say
  // what it actually is.
  if (values.shelterType === 'other' && !values.shelterDescription.trim()) {
    errors.shelterDescription = 'Description is required for "Other" shelters.';
  }

  validateMaxOccupants(values, errors);

  return errors;
}
