import { describe, expect, it, vi } from 'vitest';
import {
  mapDashboardProfileRow,
  mapDirectoryMemberRow,
  mapImportantDateRow,
  mapMemberProfileRow,
  mapPaymentRow,
} from '@/lib/row-mappers';

vi.mock('@/lib/storage-public-url', () => ({
  normalizeStoragePublicUrl: (path: string | null) =>
    path ? `https://cdn.example.com/${path}` : undefined,
}));

vi.mock('@/constants/transport', () => ({
  TRANSPORT_MODES: [
    { value: 'drive', label: 'Drive' },
    { value: 'fly', label: 'Fly' },
  ],
}));

describe('mapMemberProfileRow', () => {
  const base: Record<string, unknown> = {
    id: 'u1',
    name: 'Alice Smith',
    first_name: 'Alice',
    last_name: 'Smith',
    email: 'alice@example.com',
    phone: '555-1234',
    bio: 'Hello',
    birthday: '1990-01-01',
    profile_photo_path: 'avatars/alice.jpg',
    home_city: 'San Francisco',
    playa_name: 'Sparky',
    role: 'member',
    status: 'active',
    directory_name_display: 'Alice S.',
    emergency_contact_name: 'Bob Smith',
    emergency_contact_phone: '555-5678',
    emergency_contact_relationship: 'Sibling',
    year_joined: 2019,
    arrival_date: '2024-08-25',
    departure_date: '2024-09-02',
    is_build_week: false,
    build_arrival_date: null,
    is_strike: false,
    transport_mode: 'drive',
    departure_transport_mode: 'fly',
    dietary_restrictions: ['vegan', 'gluten-free'],
    has_epipen: false,
    tshirt_size: 'M',
    cook_or_clean_preference: 'cook',
    ticket_status: 'confirmed',
    referral_code: 'ALICE123',
    is_attending_this_year: true,
    attendance_response: 'attending',
    selected_dues_tier: 'standard',
    push_notification_prefs: { shifts: true, announcements: false },
    email_marketing_opt_in: true,
    social_media: null,
    show_socials_in_directory: true,
  };

  it('maps core identity fields', () => {
    const result = mapMemberProfileRow(base);
    expect(result.id).toBe('u1');
    expect(result.firstName).toBe('Alice');
    expect(result.lastName).toBe('Smith');
    expect(result.email).toBe('alice@example.com');
    expect(result.playaName).toBe('Sparky');
  });

  it('normalizes profile photo path', () => {
    const result = mapMemberProfileRow(base);
    expect(result.profilePhotoUrl).toBe('https://cdn.example.com/avatars/alice.jpg');
  });

  it('returns undefined profilePhotoUrl when path is null', () => {
    const result = mapMemberProfileRow({ ...base, profile_photo_path: null });
    expect(result.profilePhotoUrl).toBeUndefined();
  });

  it('passes through valid transport modes', () => {
    const result = mapMemberProfileRow(base);
    expect(result.transportMode).toBe('drive');
    expect(result.departureTransportMode).toBe('fly');
  });

  it('rejects invalid transport mode', () => {
    const result = mapMemberProfileRow({ ...base, transport_mode: 'teleport' });
    expect(result.transportMode).toBeUndefined();
  });

  it('maps dietary restrictions as array', () => {
    const result = mapMemberProfileRow(base);
    expect(result.dietaryRestrictions).toEqual(['vegan', 'gluten-free']);
  });

  it('returns undefined for null dietary_restrictions', () => {
    const result = mapMemberProfileRow({ ...base, dietary_restrictions: null });
    expect(result.dietaryRestrictions).toBeUndefined();
  });

  it('falls back to DEFAULT_NOTIFICATION_PREFS when push_notification_prefs is null', () => {
    const result = mapMemberProfileRow({ ...base, push_notification_prefs: null });
    expect(result.pushNotificationPrefs).toBeDefined();
  });

  it('maps emailMarketingOptIn, defaulting to false when null', () => {
    expect(mapMemberProfileRow({ ...base, email_marketing_opt_in: null }).emailMarketingOptIn).toBe(
      false,
    );
    expect(mapMemberProfileRow({ ...base, email_marketing_opt_in: true }).emailMarketingOptIn).toBe(
      true,
    );
  });
});

describe('mapDirectoryMemberRow', () => {
  const base: Record<string, unknown> = {
    id: 'u2',
    name: 'Bob Jones',
    playa_name: 'Blaze',
    email: 'bob@example.com',
    profile_photo_path: 'avatars/bob.png',
    year_joined: 2020,
    is_attending_this_year: true,
    role: 'member',
    status: 'active',
    home_city: 'Portland',
    bio: 'Explorer',
    social_media: null,
    show_socials_in_directory: false,
    directory_name_display: null,
    is_747_alumni: true,
    arrival_date: '2024-08-26',
    departure_date: '2024-09-01',
  };

  it('maps required id', () => {
    expect(mapDirectoryMemberRow(base).id).toBe('u2');
  });

  it('converts null fields to undefined', () => {
    const result = mapDirectoryMemberRow({ ...base, name: null });
    expect(result.name).toBeUndefined();
  });

  it('normalizes profile photo path', () => {
    expect(mapDirectoryMemberRow(base).profilePhotoUrl).toBe(
      'https://cdn.example.com/avatars/bob.png',
    );
  });

  it('maps is747Alumni', () => {
    expect(mapDirectoryMemberRow(base).is747Alumni).toBe(true);
  });

  it('sets shelterName to undefined (populated separately)', () => {
    expect(mapDirectoryMemberRow(base).shelterName).toBeUndefined();
  });
});

describe('mapDashboardProfileRow', () => {
  it('maps all dashboard profile fields', () => {
    const raw: Record<string, unknown> = {
      id: 'u3',
      name: 'Carol',
      email: 'carol@example.com',
      role: 'admin',
      status: 'active',
      is_attending_this_year: true,
      profile_photo_path: null,
      playa_name: 'Cee',
      home_city: 'Austin',
    };
    const result = mapDashboardProfileRow(raw);
    expect(result.id).toBe('u3');
    expect(result.name).toBe('Carol');
    expect(result.role).toBe('admin');
    expect(result.isAttendingThisYear).toBe(true);
    expect(result.profilePhotoUrl).toBeUndefined();
    expect(result.playaName).toBe('Cee');
  });

  it('converts null optional fields to undefined', () => {
    const result = mapDashboardProfileRow({ id: 'u4', name: null, email: null });
    expect(result.name).toBeUndefined();
    expect(result.email).toBeUndefined();
  });
});

describe('mapPaymentRow', () => {
  it('returns undefined for null input', () => {
    expect(mapPaymentRow(null)).toBeUndefined();
  });

  it('maps all payment fields', () => {
    const result = mapPaymentRow({
      payment_status: 'paid',
      amount_owed: 500,
      amount_paid: 500,
    });
    expect(result?.status).toBe('paid');
    expect(result?.amountOwed).toBe(500);
    expect(result?.amountPaid).toBe(500);
    expect(result?.remaining).toBe(0);
  });

  it('converts null amounts to undefined', () => {
    const result = mapPaymentRow({ payment_status: null, amount_owed: null, amount_paid: null });
    expect(result?.status).toBeUndefined();
    expect(result?.amountOwed).toBeUndefined();
    expect(result?.amountPaid).toBeUndefined();
  });

  it('computes remaining correctly with null amounts', () => {
    const result = mapPaymentRow({ payment_status: 'partial', amount_owed: 300, amount_paid: null });
    expect(result?.remaining).toBe(300);
  });

  it('uses ?? 0 not || 0 so zero amounts are preserved', () => {
    const result = mapPaymentRow({ payment_status: 'paid', amount_owed: 0, amount_paid: 0 });
    expect(result?.remaining).toBe(0);
  });
});

describe('mapImportantDateRow', () => {
  it('maps required fields', () => {
    const result = mapImportantDateRow({
      id: 'd1',
      title: 'Gates Open',
      date: '2024-08-25',
      description: null,
      category: null,
    });
    expect(result.id).toBe('d1');
    expect(result.title).toBe('Gates Open');
    expect(result.date).toBe('2024-08-25');
    expect(result.description).toBeUndefined();
    expect(result.category).toBeUndefined();
  });

  it('maps optional description and category', () => {
    const result = mapImportantDateRow({
      id: 'd2',
      title: 'Build Week',
      date: '2024-08-18',
      description: 'Set up camp',
      category: 'logistics',
    });
    expect(result.description).toBe('Set up camp');
    expect(result.category).toBe('logistics');
  });
});
