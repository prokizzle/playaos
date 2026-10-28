import { type Href, router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Icon, List, Text, useTheme } from 'react-native-paper';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { SectionError } from '@/components/member/dashboard/section-error';
import { useDashboard } from '@/hooks/use-dashboard';
import { isDashboardSectionUnavailable } from '@/lib/dashboard-status';

interface ReadinessItem {
  id: string;
  title: string;
  subtitle: string;
  complete: boolean;
  unavailable?: boolean;
  route: Href;
}

export default function ReadinessScreen() {
  const theme = useTheme();
  const { data, isLoading, dataUpdatedAt, error, refetch } = useDashboard();

  if (isLoading && !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (!data) {
    return (
      <View style={styles.center}>
        <SectionError
          message="Preparation information couldn't load."
          onRetry={() => {
            void refetch();
          }}
        />
      </View>
    );
  }
  const unavailable = (section: string) => isDashboardSectionUnavailable(data, error, section);

  const items: ReadinessItem[] = [
    {
      id: 'dues',
      title: 'Pay camp dues',
      subtitle: unavailable('payment')
        ? 'Dues status unavailable'
        : data.hasPaidBaseDues
          ? 'Paid'
          : data.payment
            ? data.payment.remaining != null
              ? `$${data.payment.remaining.toFixed(2)} remaining`
              : 'Check camp dues'
            : 'Not yet paid',
      complete: !unavailable('payment') && data.hasPaidBaseDues,
      unavailable: unavailable('payment'),
      route: '/(member)/pay-dues',
    },
    {
      id: 'documents',
      title: 'Sign documents',
      subtitle: unavailable('documents')
        ? 'Document status unavailable'
        : data.unsignedDocumentsCount === 0
          ? 'All signed'
          : `${data.unsignedDocumentsCount} awaiting signature`,
      complete: !unavailable('documents') && data.unsignedDocumentsCount === 0,
      unavailable: unavailable('documents'),
      route: '/(member)/documents',
    },
    {
      id: 'shelter',
      title: 'Set up shelter',
      subtitle: unavailable('shelter')
        ? 'Shelter status unavailable'
        : data.shelter
          ? (data.shelter.name ?? '')
          : 'No shelter yet',
      complete: !unavailable('shelter') && !!data.shelter,
      unavailable: unavailable('shelter'),
      route: '/(member)/shelter',
    },
    {
      id: 'attending',
      title: 'Confirm attendance',
      subtitle: unavailable('profile')
        ? 'Attendance status unavailable'
        : data.profile.isAttendingThisYear
          ? 'Attending this year'
          : 'Not yet confirmed',
      complete: !unavailable('profile') && (data.profile.isAttendingThisYear ?? false),
      unavailable: unavailable('profile'),
      route: '/(member)/profile/edit',
    },
  ];

  const completed = items.filter((i) => i.complete).length;
  const unavailableCount = items.filter((i) => i.unavailable).length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
    >
      <LastUpdatedLabel updatedAt={dataUpdatedAt} label="Preparation snapshot" />
      {unavailableCount > 0 && (
        <SectionError
          message="Some preparation statuses are unavailable."
          onRetry={() => {
            void refetch();
          }}
        />
      )}
      <Text variant="headlineMedium" style={styles.title}>
        Camp Readiness
      </Text>
      <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 24 }}>
        {completed} of {items.length} confirmed
        {unavailableCount > 0 ? ` · ${unavailableCount} unavailable` : ''}
      </Text>

      {items.map((item) => (
        <List.Item
          key={item.id}
          title={item.title}
          description={item.subtitle}
          left={() => (
            <Icon
              source={
                item.unavailable
                  ? 'alert-circle-outline'
                  : item.complete
                    ? 'check-circle'
                    : 'circle-outline'
              }
              size={24}
              color={item.complete ? theme.colors.primary : theme.colors.onSurfaceVariant}
            />
          )}
          right={(props) => (!item.complete ? <List.Icon {...props} icon="chevron-right" /> : null)}
          onPress={item.complete ? undefined : () => router.push(item.route)}
          style={[styles.item, item.complete && { opacity: 0.6 }]}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, paddingBottom: 48 },
  title: { marginBottom: 4 },
  item: { paddingLeft: 8 },
});
