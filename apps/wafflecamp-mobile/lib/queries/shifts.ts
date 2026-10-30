import type { SupabaseClient } from '@supabase/supabase-js';
import { localDateKey } from '@/lib/camp-year';

export function getAvailableShifts(supabase: SupabaseClient, dateFrom?: string) {
  const today = dateFrom || localDateKey();
  return supabase
    .from('shifts')
    .select(
      'id, shift_date, start_time, end_time, max_slots, shift_type:shift_types(id, name, description), shift_signups!shift_signups_shift_id_fkey(count)',
    )
    .gte('shift_date', today)
    .order('shift_date', { ascending: true })
    .order('start_time', { ascending: true });
}

export function getMyShiftSignups(supabase: SupabaseClient, userId: string, dateFrom?: string) {
  const today = dateFrom || localDateKey();
  return supabase
    .from('shift_signups')
    .select(
      'id, status, shift:shifts!shift_signups_shift_id_fkey(id, shift_date, start_time, end_time, max_slots, shift_type:shift_types(id, name, description))',
    )
    .eq('user_id', userId)
    .gte('shift.shift_date', today)
    .order('shift(shift_date)', { ascending: true });
}

export function getUserShiftIds(supabase: SupabaseClient, userId: string) {
  return supabase.from('shift_signups').select('shift_id').eq('user_id', userId);
}

export function getShiftTypes(supabase: SupabaseClient) {
  return supabase.from('shift_types').select('id, name').order('name');
}
