import { describe, expect, it } from 'vitest';
import { toProfilePatch } from '@/lib/services/profile-payload';

describe('member profile PATCH payload', () => {
  it('excludes identity, authorization and separate preference fields', () => {
    expect(toProfilePatch({ id: 'other', role: 'admin', emailMarketingOptIn: true,
      profilePhotoUrl: 'https://example.com/photo', ticketConfirmationNumber: 'unsupported',
      birthday: undefined, phone: '123' })).toEqual({ phone: '123' });
  });
  it('preserves sparse writes and converts clears without losing false, zero or empty history', () => {
    expect(toProfilePatch({ birthday: '', transportMode: '', burnerAirArrivalDate: '',
      burnerAirArrivalTime: '', cookOrCleanPreference: '', phone: '', firstName: '', lastName: '',
      isBuildWeek: false, containerItemCount: 0, yearsAttended: [] })).toEqual({
      birthday: null, transportMode: null, burnerAirArrivalDate: null, burnerAirArrivalTime: null,
      cookOrCleanPreference: null, phone: null, firstName: '', lastName: '',
      isBuildWeek: false, containerItemCount: 0, yearsAttended: [] });
  });
  it('replaces the social form explicitly so removed handles do not survive server merges', () => {
    expect(toProfilePatch({ socialMedia: { instagram: 'campmate', twitter: '' } })).toEqual({
      socialMedia: { instagram: 'campmate', twitter: null, tiktok: null, facebook: null } });
    expect(toProfilePatch({ socialMedia: {} })).toEqual({
      socialMedia: { instagram: null, twitter: null, tiktok: null, facebook: null } });
  });
  it('leaves form values untouched', () => {
    const data = { bio: '  my story  ', socialMedia: { instagram: 'campmate' } };
    expect(toProfilePatch(data)).toMatchObject({ bio: '  my story  ' });
    expect(data.socialMedia).toEqual({ instagram: 'campmate' });
  });
});
