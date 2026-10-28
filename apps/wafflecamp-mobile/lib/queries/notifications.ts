import type { SupabaseClient } from '@supabase/supabase-js';

export function getUserNotifications(supabase: SupabaseClient, userId: string) {
  return supabase.rpc('get_user_notifications' as never, { uid: userId } as never);
}

export function getUnreadNotificationCount(supabase: SupabaseClient, userId: string) {
  return supabase.rpc('unread_notification_count' as never, { uid: userId } as never);
}

export function markNotificationRead(
  supabase: SupabaseClient,
  notificationId: string,
  userId: string,
) {
  return (
    supabase.from('notification_reads' as never) as ReturnType<SupabaseClient['from']>
  ).upsert({ notification_id: notificationId, user_id: userId } as never, {
    onConflict: 'notification_id,user_id',
  });
}

export function markAllNotificationsRead(
  supabase: SupabaseClient,
  notificationIds: string[],
  userId: string,
) {
  const rows = notificationIds.map((notificationId) => ({
    notification_id: notificationId,
    user_id: userId,
  }));
  return (
    supabase.from('notification_reads' as never) as ReturnType<SupabaseClient['from']>
  ).upsert(rows as never, { onConflict: 'notification_id,user_id' });
}
