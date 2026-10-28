import { router } from 'expo-router';
import { useCallback } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text, useTheme } from 'react-native-paper';
import { NotificationRow } from '@/components/member/notification-row';
import { useMarkAllRead, useMarkRead, useNotifications } from '@/hooks/use-notifications';
import { openUrl } from '@/lib/browser';
import { CATEGORY_ROUTES } from '@/lib/notifications';
import type { Notification } from '@/types/notifications';

export default function InboxScreen() {
  const theme = useTheme();
  const { data: notifications, isLoading, error, refetch, isRefetching } = useNotifications();
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();

  const unreadIds = (notifications ?? []).filter((n) => n.readAt === null).map((n) => n.id);

  const handlePress = useCallback(
    (notification: Notification) => {
      if (notification.readAt === null) {
        markRead.mutate(notification.id);
      }
      const route = CATEGORY_ROUTES[notification.category];
      if (route) {
        if (route.startsWith('http')) {
          openUrl(route).catch(() => {});
        } else {
          router.dismiss();
          requestAnimationFrame(() => {
            router.push(route as any);
          });
        }
      }
    },
    [markRead],
  );

  const handleMarkAllRead = useCallback(() => {
    if (unreadIds.length > 0) {
      markAllRead.mutate(unreadIds);
    }
  }, [markAllRead, unreadIds]);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.center}>
        <Text variant="bodyMedium" style={{ color: theme.colors.error }}>
          Could not load notifications.
        </Text>
        <Button mode="outlined" onPress={() => refetch()} style={{ marginTop: 8 }}>
          Retry
        </Button>
      </View>
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      {unreadIds.length > 0 && (
        <View style={styles.markAllRow}>
          <Button mode="text" compact onPress={handleMarkAllRead} loading={markAllRead.isPending}>
            Mark All Read
          </Button>
        </View>
      )}
      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <NotificationRow notification={item} onPress={handlePress} />}
        refreshing={isRefetching}
        onRefresh={refetch}
        contentContainerStyle={
          !notifications || notifications.length === 0 ? styles.emptyContainer : undefined
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text
              variant="bodyLarge"
              style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center' }}
            >
              No notifications yet
            </Text>
            <Text
              variant="bodySmall"
              style={{
                color: theme.colors.onSurfaceVariant,
                textAlign: 'center',
                marginTop: 8,
              }}
            >
              You'll see shift reminders, payment updates, and camp announcements here.
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  markAllRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  empty: { paddingVertical: 64, paddingHorizontal: 24 },
  emptyContainer: { flexGrow: 1, justifyContent: 'center' },
});
