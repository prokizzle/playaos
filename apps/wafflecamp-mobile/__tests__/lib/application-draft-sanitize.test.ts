import { describe, expect, it } from 'vitest';

import { stripEmptyApplicationDraftFields } from '@/lib/application-draft-sanitize';

describe('stripEmptyApplicationDraftFields', () => {
  it('removes empty enum fields the API rejects', () => {
    const payload = {
      firstName: 'Jane',
      howHeard: '',
      burningManBefore: '',
      shelterType: '',
      ticketStatus: '',
    };

    expect(stripEmptyApplicationDraftFields({ ...payload })).toEqual({
      firstName: 'Jane',
    });
  });

  it('removes blank homeCity', () => {
    expect(
      stripEmptyApplicationDraftFields({
        firstName: 'Jane',
        homeCity: '   ',
      }),
    ).toEqual({ firstName: 'Jane' });
  });

  it('drops invalid birthdays so auto-save does not 400-loop on malformed drafts', () => {
    expect(
      stripEmptyApplicationDraftFields({
        firstName: 'Jane',
        birthday: '1990-02-31',
      }),
    ).toEqual({ firstName: 'Jane' });

    expect(
      stripEmptyApplicationDraftFields({
        firstName: 'Jane',
        birthday: 'not-a-date',
      }),
    ).toEqual({ firstName: 'Jane' });
  });

  it('normalizes valid birthdays', () => {
    expect(
      stripEmptyApplicationDraftFields({
        firstName: 'Jane',
        birthday: ' 1990-01-15 ',
      }),
    ).toEqual({
      firstName: 'Jane',
      birthday: '1990-01-15',
    });
  });

  it('drops null and undefined birthdays', () => {
    expect(
      stripEmptyApplicationDraftFields({
        firstName: 'Jane',
        birthday: null,
      }),
    ).toEqual({ firstName: 'Jane' });

    expect(
      stripEmptyApplicationDraftFields({
        firstName: 'Jane',
        birthday: undefined,
      }),
    ).toEqual({ firstName: 'Jane' });
  });

  it('leaves unrelated fields untouched', () => {
    const payload = {
      firstName: 'Jane',
      lastName: 'Doe',
      phone: '555-1234',
      buildAvailable: true,
    };

    expect(stripEmptyApplicationDraftFields({ ...payload })).toEqual(payload);
  });
});
