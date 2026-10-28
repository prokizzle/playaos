import { router } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Text, useTheme } from 'react-native-paper';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { usePayments } from '@/hooks/use-payments';

export default function PaymentsScreen() {
  const theme = useTheme();
  const { data, isLoading, error, refetch, isRefetching } = usePayments();

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (error) {
    return (
      <QueryErrorState
        error={error}
        context="payments-list"
        fallback="We couldn’t load your payments. Please try again."
        onRetry={() => refetch()}
      />
    );
  }
  if (!data) return null;

  const { status, history } = data;
  const statusLabel = status?.paymentStatus ?? 'Unknown';
  const statusColor = (() => {
    switch (statusLabel.toLowerCase()) {
      case 'paid':
        return theme.colors.secondary;
      case 'partial':
        return theme.colors.tertiary;
      case 'overdue':
        return theme.colors.error;
      default:
        return theme.colors.onSurfaceVariant;
    }
  })();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
    >
      {/* Status Card */}
      {status && (
        <Card mode="outlined">
          <Card.Content>
            <View style={styles.statusCenter}>
              <Text
                variant="titleMedium"
                style={{ color: statusColor, textTransform: 'capitalize' }}
              >
                {statusLabel}
              </Text>
              {status.amountPaid != null && (
                <Text
                  variant="displaySmall"
                  style={[styles.mtSm, { color: theme.colors.onSurface }]}
                >
                  ${status.amountPaid.toFixed(2)}
                </Text>
              )}
              {status.amountOwed != null && (
                <Text
                  variant="bodySmall"
                  style={[styles.mtXxs, { color: theme.colors.onSurfaceVariant }]}
                >
                  of ${status.amountOwed.toFixed(2)} total
                </Text>
              )}
              {status.remaining != null && status.remaining > 0 && (
                <View style={[styles.fullWidth, styles.mtLg]}>
                  <View
                    style={[styles.progressTrack, { backgroundColor: theme.colors.surfaceVariant }]}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        {
                          backgroundColor: theme.colors.primary,
                          width: `${Math.min(100, ((status.amountPaid ?? 0) / (status.amountOwed ?? 1)) * 100)}%`,
                        },
                      ]}
                    />
                  </View>
                  <Text
                    variant="labelSmall"
                    style={[
                      styles.mtXs,
                      styles.textCenter,
                      { color: theme.colors.onSurfaceVariant },
                    ]}
                  >
                    ${status.remaining.toFixed(2)} remaining
                  </Text>
                </View>
              )}
            </View>
          </Card.Content>
        </Card>
      )}

      {/* Make Payment */}
      <Button
        mode="contained"
        onPress={() => router.push('/(member)/pay-dues')}
        contentStyle={styles.buttonContent}
      >
        Make a Payment
      </Button>

      {/* Payment History */}
      {history.length > 0 && (
        <Card mode="outlined">
          <Card.Title title="Payment History" />
          <Card.Content>
            {history.map((item) => (
              <View
                key={item.id}
                style={[styles.historyRow, { borderBottomColor: theme.colors.surfaceVariant }]}
              >
                <View style={styles.rowBetween}>
                  <Text variant="titleSmall">${item.amount.toFixed(2)}</Text>
                  <Text
                    variant="labelSmall"
                    style={{
                      color:
                        (item.status as string) === 'completed'
                          ? theme.colors.secondary
                          : theme.colors.onSurfaceVariant,
                      textTransform: 'capitalize',
                    }}
                  >
                    {item.status}
                  </Text>
                </View>
                <View style={[styles.rowBetween, styles.mtXxs]}>
                  {item.method && (
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {item.method}
                    </Text>
                  )}
                  {item.paymentDate && (
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      {item.paymentDate}
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </Card.Content>
        </Card>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  statusCenter: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  fullWidth: {
    width: '100%',
  },
  progressTrack: {
    height: 8,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 9999,
  },
  historyRow: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  textCenter: {
    textAlign: 'center',
  },
  buttonContent: {
    paddingVertical: 6,
  },
  mtXxs: {
    marginTop: 2,
  },
  mtXs: {
    marginTop: 4,
  },
  mtSm: {
    marginTop: 8,
  },
  mtLg: {
    marginTop: 16,
  },
});
