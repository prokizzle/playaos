import { StyleSheet, View } from 'react-native';
import { Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import type { Notification } from '@/types/notifications';

const CATEGORY_ICONS: Record<string, string> = {
  payment_confirmation: 'cash-check',
  payment_reminder: 'cash-clock',
  payment_nudge: 'cash-clock',
  application_received: 'file-document-check',
  application_approved: 'check-circle',
  application_rejected: 'close-circle',
  application_waitlisted: 'clock-outline',
  interview_invite: 'calendar-account',
  interviewer_assigned: 'account-search',
  shift_assignment_notification: 'calendar-clock',
  shift_reminder: 'alarm',
  admin_broadcast: 'bullhorn',
  shelter_invitation: 'tent',
  new_applicant_notification: 'account-plus',
  chat_group_invitation: 'chat',
};

function getCategoryIcon(category: string): string {
  return CATEGORY_ICONS[category] ?? 'bell';
}

function formatRelativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffMs = now - then;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(dateStr).toLocaleDateString();
}

interface NotificationRowProps {
  notification: Notification;
  onPress: (notification: Notification) => void;
}

export function NotificationRow({ notification, onPress }: NotificationRowProps) {
  const theme = useTheme();
  const isUnread = notification.readAt === null;

  return (
    <TouchableRipple onPress={() => onPress(notification)}>
      <View
        style={[
          styles.row,
          { borderBottomColor: theme.colors.surfaceVariant },
          isUnread && { backgroundColor: theme.colors.elevation.level1 },
        ]}
      >
        <View style={styles.iconContainer}>
          <Icon
            source={getCategoryIcon(notification.category)}
            size={24}
            color={isUnread ? theme.colors.primary : theme.colors.onSurfaceVariant}
          />
        </View>
        <View style={styles.content}>
          <View style={styles.titleRow}>
            <Text
              variant="titleSmall"
              numberOfLines={1}
              style={[
                styles.title,
                { color: theme.colors.onSurface },
                !isUnread && { fontWeight: '400' },
              ]}
            >
              {notification.title}
            </Text>
            <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {formatRelativeTime(notification.createdAt)}
            </Text>
          </View>
          <Text
            variant="bodySmall"
            numberOfLines={1}
            style={{ color: theme.colors.onSurfaceVariant }}
          >
            {notification.body}
          </Text>
        </View>
        {isUnread && <View style={[styles.unreadDot, { backgroundColor: theme.colors.primary }]} />}
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  content: {
    flex: 1,
    marginRight: 8,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  title: {
    flex: 1,
    marginRight: 8,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
