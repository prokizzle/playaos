import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Dialog,
  Portal,
  Text,
  useTheme,
} from 'react-native-paper';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { useBikes, useRequestBikeRental } from '@/hooks/use-bikes';
import type { BikeRentalStatus, BikeType } from '@/types/bike';

function StatusBadge({ status }: { status: BikeRentalStatus }) {
  const theme = useTheme();
  const badgeColor =
    status === 'active'
      ? theme.colors.primary
      : status === 'pending'
        ? theme.colors.secondary
        : theme.colors.onSurfaceVariant;

  return (
    <View style={[styles.badge, { backgroundColor: `${badgeColor}1F`, borderColor: badgeColor }]}>
      <Text style={[styles.badgeText, { color: badgeColor }]}>
        {status.charAt(0).toUpperCase() + status.slice(1)}
      </Text>
    </View>
  );
}

export default function BikesScreen() {
  const theme = useTheme();
  const { data, isLoading, error, refetch, isRefetching } = useBikes();
  const requestRental = useRequestBikeRental();
  const [confirmBikeType, setConfirmBikeType] = useState<BikeType | null>(null);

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
        context="bikes-list"
        fallback="We couldn’t load bike rentals. Please try again."
        onRetry={() => refetch()}
      />
    );
  }
  if (!data) return null;

  const { rental, bikeTypes } = data;

  function handleConfirmRequest() {
    if (!confirmBikeType) return;
    requestRental.mutate(confirmBikeType.id, {
      onSettled: () => setConfirmBikeType(null),
    });
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={[styles.iconCircle, { backgroundColor: theme.colors.secondaryContainer }]}>
          <MaterialCommunityIcons name="bicycle" size={24} color={theme.colors.secondary} />
        </View>
        <View style={styles.flex1}>
          <Text variant="headlineSmall">{rental ? 'Your Rental' : 'Bike Rentals'}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {rental ? 'Your current rental' : 'Browse available bikes'}
          </Text>
        </View>
      </View>

      {rental ? (
        /* Active Rental */
        <Card mode="outlined">
          <Card.Title
            title="Your Rental"
            left={() => (
              <MaterialCommunityIcons name="bicycle" size={18} color={theme.colors.primary} />
            )}
          />
          <Card.Content>
            <View style={styles.infoRow}>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                Bike Type
              </Text>
              <Text variant="bodyMedium">{rental.bikeType}</Text>
            </View>
            {rental.bikeNumber && (
              <View style={styles.infoRow}>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  Bike Number
                </Text>
                <Text variant="bodyMedium">{rental.bikeNumber}</Text>
              </View>
            )}
            {rental.pickupLocation && (
              <View style={styles.infoRow}>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  Pickup Location
                </Text>
                <Text variant="bodyMedium">{rental.pickupLocation}</Text>
              </View>
            )}
            {rental.returnInstructions && (
              <View style={styles.infoRow}>
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  Return Instructions
                </Text>
                <Text variant="bodyMedium">{rental.returnInstructions}</Text>
              </View>
            )}
            <View style={[styles.infoRow, styles.mtSm]}>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                Status
              </Text>
              <StatusBadge status={rental.status} />
            </View>
          </Card.Content>
        </Card>
      ) : bikeTypes.length === 0 ? (
        /* Empty state */
        <Card mode="outlined">
          <Card.Content>
            <Text
              variant="bodyMedium"
              style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}
            >
              No bike types are currently available. Check back later.
            </Text>
          </Card.Content>
        </Card>
      ) : (
        /* Bike Type Browser — list */
        bikeTypes.map((bt) => (
          <Card key={bt.id} mode="outlined" style={styles.bikeTypeCard}>
            <Card.Content>
              <View style={styles.bikeTypeHeader}>
                <View style={styles.flex1}>
                  <Text variant="titleMedium">{bt.name}</Text>
                  <Text
                    variant="bodySmall"
                    style={[styles.mtXxs, { color: theme.colors.onSurfaceVariant }]}
                  >
                    {bt.description}
                  </Text>
                </View>
                <View
                  style={[
                    styles.availBadge,
                    {
                      backgroundColor:
                        bt.available > 0
                          ? theme.colors.primaryContainer
                          : theme.colors.errorContainer,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.availText,
                      { color: bt.available > 0 ? theme.colors.primary : theme.colors.error },
                    ]}
                  >
                    {bt.available} available
                  </Text>
                </View>
              </View>
              <Button
                mode="outlined"
                compact
                style={styles.mtSm}
                disabled={bt.available === 0 || requestRental.isPending}
                onPress={() => setConfirmBikeType(bt)}
              >
                Request
              </Button>
            </Card.Content>
          </Card>
        ))
      )}

      {/* Confirmation Dialog */}
      <Portal>
        <Dialog visible={confirmBikeType != null} onDismiss={() => setConfirmBikeType(null)}>
          <Dialog.Title>Request Bike Rental</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              Request a {confirmBikeType?.name ?? 'bike'}? You will be notified when your rental is
              ready for pickup.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmBikeType(null)}>Cancel</Button>
            <Button onPress={handleConfirmRequest}>Request</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  flex1: { flex: 1 },
  content: {
    padding: 16,
    paddingBottom: 48,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '600',
  },
  bikeTypeCard: {
    marginBottom: 4,
  },
  bikeTypeHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  availBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  availText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyText: {
    textAlign: 'center',
  },
  mtXxs: {
    marginTop: 2,
  },
  mtSm: {
    marginTop: 8,
  },
});
