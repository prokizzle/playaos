import type { SupabaseClient } from '@supabase/supabase-js';
import { campYear, localDateKey } from '@/lib/camp-year';
import { logger } from '@/lib/logger';
import { getMemberCurrentYear } from '@/lib/queries/profiles';
import type { Database } from '@/types/database';

export async function fetchDashboardData(supabase: SupabaseClient<Database>, userId: string) {
  const year = campYear();
  const today = localDateKey();

  const [
    profileResult,
    paymentResult,
    duesResult,
    shelterResult,
    shiftsResult,
    signableDocsResult,
    userSignaturesResult,
    datesResult,
  ] = await Promise.all([
    getMemberCurrentYear(
      supabase,
      userId,
      'id, name, email, role, status, referral_code, is_attending_this_year, profile_photo_path, playa_name, home_city',
    ),

    supabase
      .from('user_payment_status')
      .select('amount_owed, amount_paid, payment_status')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle(),

    supabase
      .from('member_dues_status')
      .select('has_paid_base_dues')
      .eq('user_id', userId)
      .maybeSingle(),

    supabase
      .from('shelter_assignments')
      .select('shelter:shelters(id, name, shelter_type)')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle(),

    supabase
      .from('shift_signups')
      .select(
        'id, shift:shifts!shift_signups_shift_id_fkey(id, shift_date, start_time, end_time, shift_type:shift_types(name))',
      )
      .eq('user_id', userId)
      .gte('shift.shift_date', today)
      .order('shift(shift_date)', { ascending: true })
      .limit(5),

    supabase
      .from('documents')
      .select('id')
      .eq('requires_esignature', true)
      .eq('is_active', true)
      .eq('year', year),

    supabase
      .from('document_signatures')
      .select('document_id')
      .eq('user_id', userId)
      .not('signed_at', 'is', null),

    supabase
      .from('important_dates')
      .select('id, title, date, description, category')
      .eq('year', year)
      .eq('is_visible', true)
      .gte('date', today)
      .order('date', { ascending: true })
      .limit(5),
  ]);

  // Profile is critical — throw immediately
  if (profileResult.error) {
    logger.captureException(profileResult.error, { context: 'dashboard-profile', userId });
    throw profileResult.error;
  }
  if (!profileResult.data) {
    const err = new Error('Profile not found');
    logger.captureException(err, { context: 'dashboard-profile-missing', userId });
    throw err;
  }

  // Track which non-critical sections failed so the UI can show indicators
  const failedSections = new Set<string>();

  if (paymentResult.error) {
    logger.captureException(paymentResult.error, { context: 'dashboard-payment', userId });
    failedSections.add('payment');
  }
  if (duesResult.error) {
    logger.captureException(duesResult.error, { context: 'dashboard-dues', userId });
    failedSections.add('payment');
  }
  if (shelterResult.error) {
    logger.captureException(shelterResult.error, { context: 'dashboard-shelter', userId });
    failedSections.add('shelter');
  }
  if (shiftsResult.error) {
    logger.captureException(shiftsResult.error, { context: 'dashboard-shifts', userId });
    failedSections.add('shifts');
  }
  if (signableDocsResult.error) {
    logger.captureException(signableDocsResult.error, { context: 'dashboard-docs', userId });
    failedSections.add('documents');
  }
  if (userSignaturesResult.error) {
    logger.captureException(userSignaturesResult.error, {
      context: 'dashboard-doc-signatures',
      userId,
    });
    failedSections.add('documents');
  }
  if (datesResult.error) {
    logger.captureException(datesResult.error, { context: 'dashboard-dates', userId });
    failedSections.add('dates');
  }

  return {
    profileResult,
    paymentResult,
    duesResult,
    shelterResult,
    shiftsResult,
    signableDocsResult,
    userSignaturesResult,
    datesResult,
    failedSections,
  };
}
