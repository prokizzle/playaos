import { describe, expect, it } from 'vitest';
import { stepContributeSchema } from '@/components/applicant/application/step-contribute.schema';
import { BUILD_ARRIVAL_OPTIONS, STRIKE_DEPARTURE_OPTIONS } from '@/types/application';

const buildArrival = BUILD_ARRIVAL_OPTIONS[0].value;
const strikeDeparture = STRIKE_DEPARTURE_OPTIONS[0].value;

describe('stepContributeSchema', () => {
  it('passes with both toggles off', () => {
    expect(
      stepContributeSchema.safeParse({ buildAvailable: false, strikeAvailable: false }).success,
    ).toBe(true);
  });

  it('requires date + skill when buildAvailable', () => {
    expect(
      stepContributeSchema.safeParse({ buildAvailable: true, strikeAvailable: false }).success,
    ).toBe(false);
    expect(
      stepContributeSchema.safeParse({
        buildAvailable: true,
        strikeAvailable: false,
        buildArrival,
        buildSkills: 'Carpentry',
      }).success,
    ).toBe(true);
  });

  it('requires date + skill when strikeAvailable', () => {
    expect(
      stepContributeSchema.safeParse({ buildAvailable: false, strikeAvailable: true }).success,
    ).toBe(false);
    expect(
      stepContributeSchema.safeParse({
        buildAvailable: false,
        strikeAvailable: true,
        strikeDeparture,
        strikeHelp: 'Packing',
      }).success,
    ).toBe(true);
  });

  it('rejects out-of-set buildArrival when buildAvailable', () => {
    const result = stepContributeSchema.safeParse({
      buildAvailable: true,
      strikeAvailable: false,
      buildArrival: '1999-01-01',
      buildSkills: 'Carpentry',
    });
    expect(result.success).toBe(false);
  });

  it('rejects out-of-set strikeDeparture when strikeAvailable', () => {
    const result = stepContributeSchema.safeParse({
      buildAvailable: false,
      strikeAvailable: true,
      strikeDeparture: '1999-01-01',
      strikeHelp: 'Packing',
    });
    expect(result.success).toBe(false);
  });
});
