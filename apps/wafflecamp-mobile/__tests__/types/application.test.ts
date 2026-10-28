import { describe, it, expect } from 'vitest';
import {
  HOW_HEARD_OPTIONS,
  SHELTER_TYPE_OPTIONS,
  TICKET_STATUS_OPTIONS,
  BUILD_SKILLS,
  STRIKE_SKILLS,
} from '@/types/application';

describe('HOW_HEARD_OPTIONS', () => {
  it('contains expected values', () => {
    const values = HOW_HEARD_OPTIONS.map((o) => o.value);
    expect(values).toEqual(['friend', 'social_media', 'burning_man_forums', 'other_event', 'other']);
  });

  it('each option has a label', () => {
    for (const option of HOW_HEARD_OPTIONS) {
      expect(option.label).toBeTruthy();
    }
  });
});

describe('SHELTER_TYPE_OPTIONS', () => {
  it('contains expected values', () => {
    const values = SHELTER_TYPE_OPTIONS.map((o) => o.value);
    expect(values).toEqual(['joining_rv', 'bringing_rv', 'shiftpod_tent', 'car', 'truck', 'van']);
  });

  it('each option has a label', () => {
    for (const option of SHELTER_TYPE_OPTIONS) {
      expect(option.label).toBeTruthy();
    }
  });
});

describe('TICKET_STATUS_OPTIONS', () => {
  it('contains expected values', () => {
    const values = TICKET_STATUS_OPTIONS.map((o) => o.value);
    expect(values).toEqual(['have_ticket', 'looking']);
  });

  it('each option has a label', () => {
    for (const option of TICKET_STATUS_OPTIONS) {
      expect(option.label).toBeTruthy();
    }
  });
});

describe('BUILD_SKILLS', () => {
  it('has items', () => {
    expect(BUILD_SKILLS.length).toBeGreaterThan(0);
  });

  it('contains expected skills', () => {
    expect(BUILD_SKILLS).toContain('Carpentry');
    expect(BUILD_SKILLS).toContain('Electrical');
    expect(BUILD_SKILLS).toContain('Heavy Lifting');
  });
});

describe('STRIKE_SKILLS', () => {
  it('has items', () => {
    expect(STRIKE_SKILLS.length).toBeGreaterThan(0);
  });

  it('contains expected skills', () => {
    expect(STRIKE_SKILLS).toContain('Packing');
    expect(STRIKE_SKILLS).toContain('Trash/MOOP');
    expect(STRIKE_SKILLS).toContain('Organization');
  });
});

