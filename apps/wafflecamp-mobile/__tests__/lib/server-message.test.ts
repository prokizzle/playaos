import { describe, expect, it } from 'vitest';

import {
  PASSTHROUGH_RULES,
  REMAP_RULES,
  sanitizeServerMessage,
} from '../../lib/server-message';

const FALLBACK = 'Something went wrong. Please try again.';

function textOf(raw: unknown): string {
  return sanitizeServerMessage(raw, FALLBACK).text;
}

describe('sanitizeServerMessage', () => {
  describe('contract violations', () => {
    it('strips the prefix from an allowlisted precondition message', () => {
      const result = sanitizeServerMessage(
        new Error('Contract violation (precondition): Length is required for this shelter type'),
        FALLBACK,
      );
      expect(result.text).toBe('Length is required for this shelter type');
      expect(result.source).toBe('passthrough');
    });

    it('keeps the raw string for logging', () => {
      const raw = 'Contract violation (precondition): Length is required for this shelter type';
      expect(sanitizeServerMessage(new Error(raw), FALLBACK).raw).toBe(raw);
    });

    it.each([
      'Contract violation (postcondition): Rental is checked_out but bike status is "available"',
      'Contract violation (invariant): Application/profile status desync: (approved, pending) is not a valid pair',
    ])('suppresses non-precondition contract types: %s', (raw) => {
      const result = sanitizeServerMessage(new Error(raw), FALLBACK);
      expect(result.text).toBe(FALLBACK);
      expect(result.source).toBe('suppressed');
    });

    it.each([
      // Raw UUID echo
      'Contract violation (precondition): shelterId must be a valid UUID, got: 12345',
      // Internal enum dump
      'Contract violation (precondition): value must be one of [application_received, interview_invite], got: foo',
      // State-machine graph
      'Contract violation (precondition): Invalid profile status transition: registered → interviewed. Allowed: [pending, active]',
      // DB column name
      'Contract violation (precondition): Paid vendor payment must have a paid_date',
      // Internal route map
      'Contract violation (precondition): path must be one of [/apply, /admin/dashboard], got: /x',
    ])('suppresses precondition messages that are not allowlisted: %s', (raw) => {
      const result = sanitizeServerMessage(new Error(raw), FALLBACK);
      expect(result.text).toBe(FALLBACK);
      expect(result.source).toBe('suppressed');
    });

    it('never leaks the words "Contract violation" to the user', () => {
      const raws = [
        'Contract violation (precondition): Length is required for this shelter type',
        'Contract violation (invariant): Circular dependency detected.',
        'Contract violation',
      ];
      for (const raw of raws) {
        expect(textOf(new Error(raw))).not.toMatch(/contract violation/i);
      }
    });
  });

  describe('allowlisted shelter messages', () => {
    it.each([
      'Length is required for this shelter type',
      'Width is required for this shelter type',
      'Height is required for this shelter type',
      'Length must be between 1 and 100 feet',
      'RV amperage is required for RV/trailer shelters',
      'RV length must be between 10 and 50 feet',
      'You already have a shelter registered for 2026',
      'Only the shelter owner can perform this action',
      'Shelter owners cannot leave their own shelter',
      'You are already assigned to this shelter',
      'Shelter is at capacity (4/4)',
    ])('passes through good copy verbatim: %s', (raw) => {
      const result = sanitizeServerMessage(new Error(raw), FALLBACK);
      expect(result.text).toBe(raw);
      expect(result.source).toBe('passthrough');
    });
  });

  describe('remapped infrastructure errors', () => {
    it('maps row-level security errors', () => {
      expect(textOf(new Error('new row violates row-level security policy for table "shelters"'))).toBe(
        'You don’t have permission to make this change.',
      );
    });

    it('maps duplicate key errors', () => {
      expect(
        textOf(new Error('duplicate key value violates unique constraint "shelters_pkey"')),
      ).toBe('This entry already exists. Please use a different value.');
    });

    it('maps expired sessions', () => {
      expect(textOf(new Error('JWT expired'))).toBe(
        'Your session has expired. Please sign in again.',
      );
    });
  });

  describe('default deny', () => {
    it.each([
      'new row violates row-level security policy',
      'Could not find a relationship between \'profiles\' and \'member_current_year\'',
      'Application/profile status desync: (approved, pending) is not a valid pair',
      'Item 3f2a9c1e-88b4-4a7d-9e02-1c5b7d3e6f10 has not been verified',
      'relation "public.shelters" does not exist',
    ])('never returns an unrecognised raw string verbatim: %s', (raw) => {
      expect(textOf(new Error(raw))).not.toBe(raw);
    });

    it('falls back for unknown text', () => {
      const result = sanitizeServerMessage(new Error('kaboom at 0x7fff'), FALLBACK);
      expect(result.text).toBe(FALLBACK);
      expect(result.source).toBe('fallback');
    });

    it('falls back for empty and whitespace messages', () => {
      expect(textOf(new Error(''))).toBe(FALLBACK);
      expect(textOf(new Error('   '))).toBe(FALLBACK);
    });

    it('falls back for non-Error values', () => {
      expect(textOf({ some: 'object' })).toBe(FALLBACK);
      expect(textOf(null)).toBe(FALLBACK);
      expect(textOf(undefined)).toBe(FALLBACK);
    });
  });

  describe('PASSTHROUGH_RULES safety invariant', () => {
    // A passthrough rule renders server text verbatim. If a rule contained an
    // open wildcard, an internal value (UUID, column name, enum dump) could ride
    // through the interpolation slot. Only literals and \d+ are permitted.
    it.each(PASSTHROUGH_RULES.map((rule) => rule.source))(
      'contains no open wildcard: %s',
      (source) => {
        // Remove the constructs that are explicitly allowed, then assert nothing
        // dangerous survives.
        const withoutAllowed = source
          .replace(/\\d\+/g, '')
          .replace(/\\[.()[\]/"'+*?$^{}|\\-]/g, '');

        expect(withoutAllowed).not.toMatch(/[.*+?]/);
        // Any shorthand class other than the \d+ already stripped above.
        expect(withoutAllowed).not.toMatch(/\\[wWsSbBdDR]/);
        expect(withoutAllowed).not.toMatch(/\[\^/);
        // A character class of any kind can span arbitrary input.
        expect(withoutAllowed).not.toMatch(/\[/);
        // Bounded quantifiers ({1,64}) are open slots too.
        expect(withoutAllowed).not.toMatch(/\{\d*,?\d*\}/);
        // Unicode property escapes.
        expect(withoutAllowed).not.toMatch(/\\[pP]\{/);
      },
    );

    it('anchors every rule at both ends', () => {
      for (const rule of PASSTHROUGH_RULES) {
        expect(rule.source.startsWith('^')).toBe(true);
        expect(rule.source.endsWith('$')).toBe(true);
      }
    });

    it('uses no regex flags', () => {
      // `m` would let ^/$ match line boundaries, so a multi-line server message
      // could smuggle extra content past an anchored rule.
      for (const rule of PASSTHROUGH_RULES) {
        expect(rule.flags).toBe('');
      }
    });

    it('rejects a rule shape that would open a slot', () => {
      // Guards the guard: these are the shapes the assertions above must catch.
      const dangerous = [
        /^Shelter [a-z_]{1,64} is required$/,
        /^Shelter \w+ is required$/,
        /^Shelter .+ is required$/,
        /^Shelter [^ ]+ is required$/,
      ];

      for (const rule of dangerous) {
        const withoutAllowed = rule.source
          .replace(/\\d\+/g, '')
          .replace(/\\[.()[\]/"'+*?$^{}|\\-]/g, '');

        const isRejected =
          /[.*+?]/.test(withoutAllowed) ||
          /\\[wWsSbBdDR]/.test(withoutAllowed) ||
          /\[/.test(withoutAllowed) ||
          /\{\d*,?\d*\}/.test(withoutAllowed);

        expect(isRejected).toBe(true);
      }
    });
  });

  describe('REMAP_RULES', () => {
    it('never maps to a message containing internal jargon', () => {
      for (const [, friendly] of REMAP_RULES) {
        expect(friendly).not.toMatch(/contract violation|postcondition|invariant|row-level|constraint "/i);
      }
    });
  });
});
