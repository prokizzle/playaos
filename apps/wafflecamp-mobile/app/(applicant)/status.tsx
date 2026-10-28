import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Dialog,
  Portal,
  Text,
  useTheme,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import NoticeCard from '@/components/forms/NoticeCard';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { useApplication } from '@/hooks/use-application';
import { useDeleteAccount } from '@/hooks/use-delete-account';
import { signOut } from '@/hooks/use-sign-out';
import { STATUS_IMAGES } from '@/lib/content/status-imagery';
import { logger } from '@/lib/logger';
import { formatDateTimeWithWeekday, formatLongDate } from '@/lib/utils';
import { useToastStore } from '@/stores/toast-store';
import { type ApplicationStatus, parseApplicationStatus } from '@/types/auth';

const STATUS_TITLES: Record<ApplicationStatus, string> = {
  none: 'Start Your Application',
  draft: 'Start Your Application',
  pending: 'Application Under Review',
  invite_sent: 'Interview Invitation Sent',
  interview_scheduled: 'Interview Scheduled',
  interviewed: 'Interview Complete',
  approved: 'Welcome to Waffles & House!',
  rejected: 'Application Not Accepted',
  waitlisted: "You're on the Waitlist",
};

function getStatusSubtitle(
  status: ApplicationStatus,
  interviewScheduledAt?: string,
  rejectionReason?: string,
): string {
  switch (status) {
    case 'none':
    case 'draft':
      return 'It takes about 5 minutes to complete';
    case 'pending':
      return "We're reviewing your application. We'll notify you when there's an update.";
    case 'invite_sent':
      return 'Check your email for interview details. Please respond within 48 hours.';
    case 'interview_scheduled':
      if (interviewScheduledAt) {
        return formatDateTimeWithWeekday(interviewScheduledAt);
      }
      return 'Your interview has been scheduled.';
    case 'interviewed':
      return "We'll notify you of our decision soon.";
    case 'approved':
      return 'Your account will be upgraded to member shortly.';
    case 'rejected':
      return rejectionReason || 'We encourage you to apply again next year.';
    case 'waitlisted':
      return "We'll contact you if a spot opens up. Keep your contact info up to date.";
  }
}

export default function ApplicationStatusScreen() {
  const { data: response, isLoading, error, refetch } = useApplication();
  const theme = useTheme();
  const deleteAccount = useDeleteAccount();
  const showToast = useToastStore((s) => s.showToast);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);

  async function onConfirmDelete() {
    try {
      await deleteAccount.mutateAsync();
      setDeleteDialogVisible(false);
    } catch {
      showToast('error', 'Could not open account deletion. Please try again.');
    }
  }

  if (isLoading)
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" />
      </View>
    );
  if (error)
    return (
      <QueryErrorState
        error={error}
        context="applicant-status"
        fallback="We couldn’t load your application. Please try again."
        onRetry={() => refetch()}
        retryLabel="Try Again"
      />
    );
  if (!response) return null;

  const app = response.application;
  const status = parseApplicationStatus(app?.status);
  const title = STATUS_TITLES[status];
  const subtitle = getStatusSubtitle(status, app?.interviewScheduledAt, app?.rejectionReason);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Image source={STATUS_IMAGES[status]} style={styles.statusImage} contentFit="cover" />

        <Text variant="headlineSmall" style={[styles.textCenter, { marginTop: 16 }]}>
          {title}
        </Text>

        <Text
          variant="bodyMedium"
          style={[styles.textCenter, { color: theme.colors.onSurfaceVariant, marginTop: 8 }]}
        >
          {subtitle}
        </Text>

        <View style={styles.actionArea}>
          {(status === 'none' || status === 'draft') && (
            <Button
              mode="contained"
              onPress={() => router.push('/(applicant)/application')}
              contentStyle={styles.btnContent}
            >
              Continue Application
            </Button>
          )}

          {status === 'pending' && (
            <Card style={styles.card}>
              <Card.Title title="What happens next?" />
              <Card.Content>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  Our team reviews each application carefully. This process typically takes 1-2
                  weeks.
                </Text>
                {app?.submittedAt && (
                  <View style={styles.infoRow}>
                    <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                      Submitted
                    </Text>
                    <Text variant="bodyMedium" style={{ fontWeight: '500' }}>
                      {formatLongDate(app.submittedAt)}
                    </Text>
                  </View>
                )}
              </Card.Content>
            </Card>
          )}

          {status === 'invite_sent' && (
            <NoticeCard variant="info" title="Check your email">
              Look for an email from Waffles & House with your interview invitation and next steps.
            </NoticeCard>
          )}

          {status === 'interview_scheduled' && (
            <Card style={styles.card}>
              <Card.Title title="Preparation Tips" />
              <Card.Content>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  Be yourself and come ready to share why you want to join Waffles & House. Think
                  about how you can contribute to our community.
                </Text>
              </Card.Content>
            </Card>
          )}

          {status === 'approved' && (
            <NoticeCard variant="success" title="Your membership is being set up">
              You'll receive an email with next steps once your account has been upgraded.
            </NoticeCard>
          )}

          {status === 'waitlisted' && (
            <NoticeCard variant="info" title="We'll notify you if a spot opens">
              Keep your contact information up to date so we can reach you.
            </NoticeCard>
          )}
        </View>

        <View style={styles.signOutWrap}>
          <Button
            mode="text"
            onPress={() => {
              void signOut().catch((error: unknown) => {
                logger.captureException(error, { context: 'applicant-sign-out' });
                showToast('error', 'Could not sign out. Please try again.');
              });
            }}
            compact
          >
            Sign Out
          </Button>
          <Button
            mode="text"
            onPress={() => setDeleteDialogVisible(true)}
            disabled={deleteAccount.isPending}
            compact
          >
            Delete my account
          </Button>
        </View>

        <Portal>
          <Dialog visible={deleteDialogVisible} onDismiss={() => setDeleteDialogVisible(false)}>
            <Dialog.Title>Delete my account</Dialog.Title>
            <Dialog.Content>
              <Text variant="bodyMedium">
                Continue to the website to confirm your identity and request account deletion.
                Opening the website does not delete your account or sign you out of this app.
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
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  scrollContent: {
    alignItems: 'center',
    padding: 24,
  },
  statusImage: {
    width: 140,
    height: 140,
    borderRadius: 70,
    marginTop: 24,
  },
  textCenter: {
    textAlign: 'center',
  },
  actionArea: {
    width: '100%',
    marginTop: 24,
  },
  card: {
    width: '100%',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  signOutWrap: {
    alignItems: 'center' as const,
    marginTop: 32,
  },
  btnContent: {
    paddingVertical: 4,
  },
});
