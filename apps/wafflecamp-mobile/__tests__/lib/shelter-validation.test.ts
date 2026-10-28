import { describe, expect, it } from 'vitest';

import {
  type ShelterFormValues,
  EMPTY_SHELTER_FORM,
  validateShelterForm,
} from '../../lib/shelter-validation';

function form(overrides: Partial<ShelterFormValues> = {}): ShelterFormValues {
  return { ...EMPTY_SHELTER_FORM, ...overrides };
}

const validDimensions = {
  shelterLengthFt: '10',
  shelterWidthFt: '10',
  shelterHeightFt: '8',
};

describe('validateShelterForm', () => {
  it('requires a shelter type', () => {
    const errors = validateShelterForm(form({ shelterType: '' }));
    expect(errors.shelterType).toBe('Select a shelter type.');
  });

  describe('dimensioned shelter types', () => {
    // Mirrors DIMENSIONED_SHELTER_TYPES in the admin app contract.
    const dimensioned = ['tent', 'shiftpod', 'hexayurt', 'car', 'truck', 'van'] as const;

    it.each(dimensioned)('requires length, width, and height for %s', (shelterType) => {
      const errors = validateShelterForm(form({ shelterType }));
      expect(errors.shelterLengthFt).toBe('Length is required.');
      expect(errors.shelterWidthFt).toBe('Width is required.');
      expect(errors.shelterHeightFt).toBe('Height is required.');
    });

    it.each(dimensioned)('accepts valid dimensions for %s', (shelterType) => {
      const errors = validateShelterForm(form({ shelterType, ...validDimensions }));
      expect(errors).toEqual({});
    });

    it('rejects dimensions outside 1-100 feet', () => {
      const errors = validateShelterForm(
        form({
          shelterType: 'tent',
          shelterLengthFt: '0',
          shelterWidthFt: '101',
          shelterHeightFt: '8',
        }),
      );
      expect(errors.shelterLengthFt).toBe('Length must be between 1 and 100 feet.');
      expect(errors.shelterWidthFt).toBe('Width must be between 1 and 100 feet.');
      expect(errors.shelterHeightFt).toBeUndefined();
    });

    it('rejects non-numeric dimensions', () => {
      const errors = validateShelterForm(
        form({ shelterType: 'tent', ...validDimensions, shelterLengthFt: 'ten' }),
      );
      expect(errors.shelterLengthFt).toBe('Length must be a whole number.');
    });

    it.each(['10ft', '10.5', '10 ', ' 10', '1e3', '0x10', '+10', '10,5'])(
      'rejects partially-numeric or non-integer input: %s',
      (raw) => {
        const errors = validateShelterForm(
          form({ shelterType: 'tent', ...validDimensions, shelterLengthFt: raw }),
        );
        // Trimmed-but-valid input stays valid; anything else must be rejected
        // rather than silently coerced by parseInt.
        if (raw.trim() === '10') {
          expect(errors.shelterLengthFt).toBeUndefined();
        } else {
          expect(errors.shelterLengthFt).toBe('Length must be a whole number.');
        }
      },
    );

    it('does not require dimensions for shelter type "other"', () => {
      expect(
        validateShelterForm(form({ shelterType: 'other', shelterDescription: 'A geodesic dome' })),
      ).toEqual({});
    });

    it('does not require dimensions for RV types', () => {
      const errors = validateShelterForm(form({ shelterType: 'rv', rvAmperage: '30' }));
      expect(errors.shelterLengthFt).toBeUndefined();
    });
  });

  describe('RV shelter types', () => {
    const rvTypes = ['rv', 'trailer'] as const;

    it.each(rvTypes)('requires amperage for %s', (shelterType) => {
      const errors = validateShelterForm(form({ shelterType }));
      expect(errors.rvAmperage).toBe('Amperage is required.');
    });

    it.each(rvTypes)('accepts amperage of 30 or 50 for %s', (shelterType) => {
      expect(validateShelterForm(form({ shelterType, rvAmperage: '30' }))).toEqual({});
      expect(validateShelterForm(form({ shelterType, rvAmperage: '50' }))).toEqual({});
    });

    it('rejects an amperage that is not 30 or 50', () => {
      const errors = validateShelterForm(form({ shelterType: 'rv', rvAmperage: '20' }));
      expect(errors.rvAmperage).toBe('Amperage must be 30 or 50.');
    });

    it('leaves RV length optional', () => {
      expect(validateShelterForm(form({ shelterType: 'rv', rvAmperage: '30' }))).toEqual({});
    });

    it('rejects an RV length outside 10-50 feet when provided', () => {
      const errors = validateShelterForm(
        form({ shelterType: 'rv', rvAmperage: '30', rvLengthFt: '60' }),
      );
      expect(errors.rvLengthFt).toBe('RV length must be between 10 and 50 feet.');
    });

    it('does not require amperage for non-RV types', () => {
      const errors = validateShelterForm(form({ shelterType: 'tent', ...validDimensions }));
      expect(errors.rvAmperage).toBeUndefined();
    });
  });

  describe('shelter description for type "other"', () => {
    // Server rule: assertShelterDescriptionIfOther in
    // waffles-admin-app/src/lib/contracts/shelters.ts
    it('requires a description when the type is "other"', () => {
      const errors = validateShelterForm(form({ shelterType: 'other' }));
      expect(errors.shelterDescription).toBe('Description is required for "Other" shelters.');
    });

    it('rejects a whitespace-only description', () => {
      const errors = validateShelterForm(
        form({ shelterType: 'other', shelterDescription: '   ' }),
      );
      expect(errors.shelterDescription).toBe('Description is required for "Other" shelters.');
    });

    it('accepts a non-empty description', () => {
      expect(
        validateShelterForm(form({ shelterType: 'other', shelterDescription: 'Geodesic dome' })),
      ).toEqual({});
    });

    it('does not require a description for any other shelter type', () => {
      const errors = validateShelterForm(form({ shelterType: 'tent', ...validDimensions }));
      expect(errors.shelterDescription).toBeUndefined();
    });
  });

  describe('max occupants', () => {
    // 'other' needs a description to isolate the occupancy assertions.
    const otherShelter = { shelterType: 'other', shelterDescription: 'Dome' } as const;

    it('requires at least 1 occupant', () => {
      const errors = validateShelterForm(form({ ...otherShelter, maxOccupants: '0' }));
      expect(errors.maxOccupants).toBe('Max occupants must be at least 1.');
    });

    it('rejects more than 20 occupants', () => {
      const errors = validateShelterForm(form({ ...otherShelter, maxOccupants: '21' }));
      expect(errors.maxOccupants).toBe('Max occupants cannot exceed 20.');
    });

    it('rejects a non-numeric value', () => {
      const errors = validateShelterForm(form({ ...otherShelter, maxOccupants: '' }));
      expect(errors.maxOccupants).toBe('Max occupants must be a whole number.');
    });

    it('rejects a non-integer occupant count', () => {
      const errors = validateShelterForm(form({ ...otherShelter, maxOccupants: '2.5' }));
      expect(errors.maxOccupants).toBe('Max occupants must be a whole number.');
    });
  });
});
