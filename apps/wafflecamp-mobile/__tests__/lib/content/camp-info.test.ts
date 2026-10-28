import { describe, it, expect } from 'vitest';
import {
  CAMP_OVERVIEW,
  CAMP_EVENTS,
  SHIFT_EXPECTATIONS,
  CAMP_AMENITIES,
  DUES_TIERS,
  DUES_INFO,
  GIVEBUTTER_CHECKOUT_HELP,
  getMinimumTierForTransport,
  isTierAllowedForTransport,
} from '@/lib/content/camp-info';

describe('CAMP_OVERVIEW', () => {
  it('has a tagline and description', () => {
    expect(CAMP_OVERVIEW.tagline).toBeTruthy();
    expect(CAMP_OVERVIEW.description).toBeTruthy();
  });
});

describe('CAMP_EVENTS', () => {
  it('is an array with items', () => {
    expect(CAMP_EVENTS.length).toBeGreaterThan(0);
  });

  it('each event has name, day, and description', () => {
    for (const event of CAMP_EVENTS) {
      expect(event.name).toBeTruthy();
      expect(event.day).toBeTruthy();
      expect(event.description).toBeTruthy();
    }
  });
});

describe('SHIFT_EXPECTATIONS', () => {
  it('has a summary', () => {
    expect(SHIFT_EXPECTATIONS.summary).toBeTruthy();
  });

  it('has requirements array with items', () => {
    expect(SHIFT_EXPECTATIONS.requirements.length).toBeGreaterThan(0);
  });

  it('each requirement has name, duration, and description', () => {
    for (const req of SHIFT_EXPECTATIONS.requirements) {
      expect(req.name).toBeTruthy();
      expect(req.duration).toBeTruthy();
      expect(req.description).toBeTruthy();
    }
  });
});

describe('CAMP_AMENITIES', () => {
  it('is an array with items', () => {
    expect(CAMP_AMENITIES.length).toBeGreaterThan(0);
  });

  it('each amenity has name and icon', () => {
    for (const amenity of CAMP_AMENITIES) {
      expect(amenity.name).toBeTruthy();
      expect(amenity.icon).toBeTruthy();
    }
  });
});

describe('DUES_TIERS', () => {
  it('has 4 tiers', () => {
    expect(DUES_TIERS).toHaveLength(4);
  });

  it('has the correct tier IDs in order', () => {
    const ids = DUES_TIERS.map((t) => t.id);
    expect(ids).toEqual(['base', 'standard', 'supporter', 'patron']);
  });

  it('has the correct amounts', () => {
    const amounts = DUES_TIERS.map((t) => t.amount);
    expect(amounts).toEqual([995, 1747, 2747, 3747]);
  });

  it('each tier has name, guideline, and description', () => {
    for (const tier of DUES_TIERS) {
      expect(tier.name).toBeTruthy();
      expect(tier.guideline).toBeTruthy();
      expect(tier.description).toBeTruthy();
    }
  });
});

describe('DUES_INFO', () => {
  it('has minAmount and maxAmount', () => {
    expect(DUES_INFO.minAmount).toBe(995);
    expect(DUES_INFO.maxAmount).toBe(3747);
  });

  it('has whatItCovers array with items', () => {
    expect(DUES_INFO.whatItCovers.length).toBeGreaterThan(0);
  });

  it('has nonprofitNote and scholarshipNote', () => {
    expect(DUES_INFO.nonprofitNote).toBeTruthy();
    expect(DUES_INFO.scholarshipNote).toBeTruthy();
  });
});

describe('GIVEBUTTER_CHECKOUT_HELP', () => {
  it('has a title', () => {
    expect(GIVEBUTTER_CHECKOUT_HELP.title).toBeTruthy();
  });

  it('has steps array with items', () => {
    expect(GIVEBUTTER_CHECKOUT_HELP.steps.length).toBeGreaterThan(0);
  });

  it('has scholarshipReminder', () => {
    expect(GIVEBUTTER_CHECKOUT_HELP.scholarshipReminder).toBeTruthy();
  });
});

describe('getMinimumTierForTransport', () => {
  it('returns "supporter" for air transport modes', () => {
    expect(getMinimumTierForTransport('burner_air')).toBe('supporter');
    expect(getMinimumTierForTransport('private_plane')).toBe('supporter');
  });

  it('returns null for ground transport modes', () => {
    expect(getMinimumTierForTransport('personal_vehicle')).toBeNull();
    expect(getMinimumTierForTransport('rideshare')).toBeNull();
    expect(getMinimumTierForTransport('rv')).toBeNull();
  });

  it('returns null for null/undefined', () => {
    expect(getMinimumTierForTransport(null)).toBeNull();
    expect(getMinimumTierForTransport(undefined)).toBeNull();
  });
});

describe('isTierAllowedForTransport', () => {
  it('allows all tiers for ground transport', () => {
    expect(isTierAllowedForTransport('base', 'personal_vehicle')).toBe(true);
    expect(isTierAllowedForTransport('standard', null)).toBe(true);
  });

  it('blocks base and standard for air transport', () => {
    expect(isTierAllowedForTransport('base', 'burner_air')).toBe(false);
    expect(isTierAllowedForTransport('standard', 'burner_air')).toBe(false);
  });

  it('allows supporter and patron for air transport', () => {
    expect(isTierAllowedForTransport('supporter', 'burner_air')).toBe(true);
    expect(isTierAllowedForTransport('patron', 'burner_air')).toBe(true);
  });

  it('allows supporter and patron for private plane', () => {
    expect(isTierAllowedForTransport('supporter', 'private_plane')).toBe(true);
    expect(isTierAllowedForTransport('patron', 'private_plane')).toBe(true);
  });
});

