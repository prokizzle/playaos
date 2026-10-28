import { MaterialCommunityIcons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as StoreReview from 'expo-store-review';
import { useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import {
  Button,
  Card,
  Dialog,
  Divider,
  List,
  Portal,
  Switch,
  Text,
  useTheme,
} from 'react-native-paper';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { useDeleteAccount } from '@/hooks/use-delete-account';
import {
  useProfile,
  useUpdateEmailMarketingOptIn,
  useUpdateNotificationPrefs,
} from '@/hooks/use-profile';
import { signOut } from '@/hooks/use-sign-out';
import { openUrl } from '@/lib/browser';
import { logger } from '@/lib/logger';
import { URLS } from '@/lib/urls';
import { useAuthStore } from '@/stores/auth-store';
import { useToastStore } from '@/stores/toast-store';
import { DEFAULT_NOTIFICATION_PREFS, type PushNotificationPrefs } from '@/types/member';

function toTitleCaseFromSnake(value?: string | null): string | undefined {
  if (!value) return undefined;
  return value
    .replace(/[_-]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

const NOTIFICATION_PREF_LABELS: {
  key: keyof PushNotificationPrefs;
  label: string;
  description: string;
}[] = [
  {
    key: 'shift_reminders',
    label: 'Shift Reminders',
    description: 'Push reminders and add assigned shifts to your device calendar',
  },
  { key: 'event_updates', label: 'Event Updates', description: 'Camp events and schedule changes' },
  {
    key: 'camp_announcements',
    label: 'Camp Announcements',
    description: 'Admin broadcasts and updates',
  },
  { key: 'payment_reminders', label: 'Payment Reminders', description: 'Dues payment reminders' },
  {
    key: 'document_requests',
    label: 'Document Requests',
    description: 'When documents need your signature',
  },
];

export default function SettingsScreen() {
  const theme = useTheme();
  const session = useAuthStore((s) => s.session);
  const role = useAuthStore((s) => s.role);
  const { data: profile, dataUpdatedAt } = useProfile();
  const updateNotificationPrefs = useUpdateNotificationPrefs();
  const updateEmailMarketingOptIn = useUpdateEmailMarketingOptIn();
  const deleteAccount = useDeleteAccount();
  const showToast = useToastStore((s) => s.showToast);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);

  const notifPrefs = profile?.pushNotificationPrefs ?? DEFAULT_NOTIFICATION_PREFS;
  const emailMarketingOptIn = profile?.emailMarketingOptIn ?? false;
  const roleLabel = toTitleCaseFromSnake(role) ?? 'Unknown';

  function handleToggleNotifPref(key: keyof PushNotificationPrefs) {
    const updated = { ...notifPrefs, [key]: !notifPrefs[key] };
    updateNotificationPrefs.mutate(updated, {
      onError: (error) => {
        logger.captureException(error, { context: 'notification-prefs-update' });
        showToast('error', 'Failed to update notification preferences');
      },
    });
  }

  function handleToggleEmailMarketingOptIn() {
    updateEmailMarketingOptIn.mutate(!emailMarketingOptIn, {
      onError: (error) => {
        logger.captureException(error, { context: 'email-marketing-opt-in-update' });
        showToast('error', 'Failed to update email preference');
      },
    });
  }

  function handleSignOut() {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => {
          void signOut().catch((error: unknown) => {
            logger.captureException(error, { context: 'sign-out' });
            showToast('error', 'Could not sign out. Please try again.');
          });
        },
      },
    ]);
  }

  async function onConfirmDelete() {
    try {
      await deleteAccount.mutateAsync();
      setDeleteDialogVisible(false);
    } catch {
      showToast('error', 'Could not open account deletion. Please try again.');
    }
  }

  async function handleRequestReview() {
    try {
      if (await StoreReview.isAvailableAsync()) await StoreReview.requestReview();
    } catch (error) {
      logger.captureException(error, { context: 'request-store-review' });
    }
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.scrollContent}
    >
      <LastUpdatedLabel updatedAt={dataUpdatedAt} />
      {/* Notifications */}
      <Card mode="outlined">
        <Card.Title
          title="Notifications"
          subtitle="Choose which notifications you receive"
          left={(props) => (
            <View
              style={[styles.iconCircle, { backgroundColor: theme.colors.primaryContainer }]}
              {...props}
            >
              <MaterialCommunityIcons name="bell" size={20} color={theme.colors.primary} />
            </View>
          )}
        />
        <Card.Content>
          {NOTIFICATION_PREF_LABELS.map(({ key, label, description }) => (
            <List.Item
              key={key}
              title={label}
              description={description}
              right={() => (
                <Switch
                  value={notifPrefs[key]}
                  onValueChange={() => handleToggleNotifPref(key)}
                  disabled={updateNotificationPrefs.isPending}
                />
              )}
            />
          ))}
          <Divider style={styles.mtSm} />
          <List.Item
            title="Community Updates (email)"
            description="Events, news, and announcements"
            right={() => (
              <Switch
                value={emailMarketingOptIn}
                onValueChange={handleToggleEmailMarketingOptIn}
                disabled={updateEmailMarketingOptIn.isPending}
              />
            )}
          />
          <Text
            variant="labelSmall"
            style={[styles.mtSm, { color: theme.colors.onSurfaceVariant }]}
            onPress={() => Linking.openSettings()}
          >
            To fully disable notifications, go to system Settings
          </Text>
        </Card.Content>
      </Card>

      {/* Account */}
      <Card mode="outlined">
        <Card.Title
          title="Account"
          left={(props) => (
            <View
              style={[styles.iconCircle, { backgroundColor: theme.colors.surfaceVariant }]}
              {...props}
            >
              <MaterialCommunityIcons name="cog" size={20} color={theme.colors.onSurfaceVariant} />
            </View>
          )}
        />
        <Card.Content>
          <List.Item title="Email" description={session?.user.email ?? 'Unknown'} />
          <List.Item title="Role" description={roleLabel} />
        </Card.Content>
      </Card>

      {/* About app */}
      <Card mode="outlined">
        <Card.Title
          title="About"
          subtitle={`Version ${Constants.expoConfig?.version ?? '1.0.0'}`}
          left={(props) => (
            <View
              style={[styles.iconCircle, { backgroundColor: theme.colors.surfaceVariant }]}
              {...props}
            >
              <MaterialCommunityIcons
                name="code-tags"
                size={20}
                color={theme.colors.onSurfaceVariant}
              />
            </View>
          )}
        />
        <Card.Content>
          <List.Item
            title="Enjoying Waffles & House?"
            description="Rate the app and help fellow campmates find us"
            left={(props) => <List.Icon {...props} icon="star-outline" />}
            onPress={handleRequestReview}
          />
        </Card.Content>
      </Card>

      {/* Links */}
      <Card mode="outlined">
        <Card.Title
          title="Links"
          left={(props) => (
            <View
              style={[styles.iconCircle, { backgroundColor: theme.colors.surfaceVariant }]}
              {...props}
            >
              <MaterialCommunityIcons name="link" size={20} color={theme.colors.onSurfaceVariant} />
            </View>
          )}
        />
        <Card.Content>
          <Button
            mode="text"
            onPress={() => openUrl(URLS.privacy)}
            contentStyle={styles.linkButton}
          >
            Privacy Policy
          </Button>
          <Button mode="text" onPress={() => openUrl(URLS.terms)} contentStyle={styles.linkButton}>
            Terms of Service
          </Button>
        </Card.Content>
      </Card>

      {/* Delete account (App Store Guideline 1.8) */}
      <Button
        mode="outlined"
        onPress={() => setDeleteDialogVisible(true)}
        disabled={deleteAccount.isPending}
        contentStyle={styles.buttonContent}
      >
        Delete my account
      </Button>

      <Portal>
        <Dialog visible={deleteDialogVisible} onDismiss={() => setDeleteDialogVisible(false)}>
          <Dialog.Title>Delete my account</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              Continue to the website to confirm your identity and request account deletion. Opening
              the website does not delete your account or sign you out of this app.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDeleteDialogVisible(false)}>Cancel</Button>
            <Button textColor={theme.colors.error} onPress={onConfirmDelete}>
              Continue on website
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      {/* Sign Out */}
      <Button
        mode="contained"
        buttonColor={theme.colors.error}
        onPress={handleSignOut}
        contentStyle={styles.buttonContent}
      >
        Sign Out
      </Button>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 48,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkButton: {
    justifyContent: 'flex-start',
  },
  buttonContent: {
    paddingVertical: 6,
  },
  mtSm: {
    marginTop: 8,
  },
});
