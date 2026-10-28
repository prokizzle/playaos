import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Card, Text, useTheme } from 'react-native-paper';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { QueryErrorState } from '@/components/ui/query-error-state';
import {
  useDeleteShelter,
  useJoinShelter,
  useLeaveShelter,
  useRespondToInvite,
  useShelter,
} from '@/hooks/use-shelter';
import type { MyAssignment, ShelterListItem } from '@/types/shelter';
import { SHELTER_TYPE_LABELS } from '@/types/shelter';

export default function ShelterScreen() {
  const theme = useTheme();
  const { data, isLoading, error, refetch, dataUpdatedAt } = useShelter();
  const respondToInvite = useRespondToInvite();
  const joinShelter = useJoinShelter();
  const leaveShelter = useLeaveShelter();
  const deleteShelter = useDeleteShelter();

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
        context="shelter-list"
        fallback="We couldn’t load your shelter. Please try again."
        onRetry={() => refetch()}
      />
    );
  }

  const confirmedAssignment = data?.myAssignments.find((a) => a.status === 'confirmed');
  const pendingInvitations = data?.myAssignments.filter((a) => a.status === 'invited') ?? [];
  const shelters = data?.shelters ?? [];

  // State A: Has confirmed shelter
  if (confirmedAssignment) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.colors.background }}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="automatic"
      >
        <ShelterDetailView
          assignment={confirmedAssignment}
          onLeave={() => {
            Alert.alert('Leave Shelter', 'Are you sure you want to leave this shelter?', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Leave',
                style: 'destructive',
                onPress: () => leaveShelter.mutate(confirmedAssignment.assignmentId),
              },
            ]);
          }}
          onDelete={() => {
            Alert.alert(
              'Delete Shelter',
              'This will remove the shelter and all assignments. Are you sure?',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: () => deleteShelter.mutate(confirmedAssignment.shelterId),
                },
              ],
            );
          }}
          onInvite={() =>
            router.push({
              pathname: '/(member)/shelter/invite' as any,
              params: { shelterId: confirmedAssignment.shelterId },
            })
          }
          isActionPending={leaveShelter.isPending || deleteShelter.isPending}
        />
      </ScrollView>
    );
  }

  // State B & C: Pending invitations and/or browseable shelters
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.scrollContent}
      contentInsetAdjustmentBehavior="automatic"
    >
      <LastUpdatedLabel updatedAt={dataUpdatedAt} />
      {/* Pending invitations */}
      {pendingInvitations.length > 0 && (
        <Card mode="outlined" style={styles.card}>
          <Card.Title
            title="Pending Invitations"
            left={(props) => (
              <View
                style={[styles.iconCircle, { backgroundColor: theme.colors.secondaryContainer }]}
                {...props}
              >
                <MaterialCommunityIcons name="email" size={20} color={theme.colors.secondary} />
              </View>
            )}
          />
          <Card.Content style={styles.cardContentGap}>
            {pendingInvitations.map((inv) => (
              <InvitationCard
                key={inv.assignmentId}
                invitation={inv}
                onAccept={() =>
                  respondToInvite.mutate({ assignmentId: inv.assignmentId, accept: true })
                }
                onDecline={() =>
                  respondToInvite.mutate({ assignmentId: inv.assignmentId, accept: false })
                }
                isPending={
                  respondToInvite.isPending &&
                  (respondToInvite.variables as any)?.assignmentId === inv.assignmentId
                }
              />
            ))}
          </Card.Content>
        </Card>
      )}

      {/* Create shelter CTA */}
      <Card mode="outlined" style={styles.card}>
        <Card.Content>
          <View style={styles.ctaContent}>
            <View style={[styles.iconCircle, { backgroundColor: theme.colors.tertiaryContainer }]}>
              <MaterialCommunityIcons name="plus-circle" size={24} color={theme.colors.tertiary} />
            </View>
            <View style={styles.flex1}>
              <Text variant="titleMedium">Create a Shelter</Text>
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                Set up your own shelter and invite campmates
              </Text>
            </View>
          </View>
          <Button mode="contained" onPress={() => router.push('/(member)/shelter/create' as any)}>
            Create Shelter
          </Button>
        </Card.Content>
      </Card>

      {/* Browse available shelters */}
      {shelters.length > 0 && (
        <Card mode="outlined" style={styles.card}>
          <Card.Title
            title="Available Shelters"
            subtitle="Join an existing shelter"
            left={(props) => (
              <View
                style={[styles.iconCircle, { backgroundColor: theme.colors.tertiaryContainer }]}
                {...props}
              >
                <MaterialCommunityIcons name="home" size={20} color={theme.colors.tertiary} />
              </View>
            )}
          />
          <Card.Content style={styles.cardContentGap}>
            {shelters.map((shelter) => (
              <ShelterListCard
                key={shelter.id}
                shelter={shelter}
                onJoin={() => {
                  Alert.alert(
                    'Join Shelter',
                    `Join ${shelter.name || SHELTER_TYPE_LABELS[shelter.shelterType]}?`,
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Join', onPress: () => joinShelter.mutate(shelter.id) },
                    ],
                  );
                }}
                isJoining={joinShelter.isPending}
              />
            ))}
          </Card.Content>
        </Card>
      )}
    </ScrollView>
  );
}

/* ------------------------------------------------------------------ */
/*  Sub-components                                                      */
/* ------------------------------------------------------------------ */

function ShelterDetailView({
  assignment,
  onLeave,
  onDelete,
  onInvite,
  isActionPending,
}: {
  assignment: MyAssignment;
  onLeave: () => void;
  onDelete: () => void;
  onInvite: () => void;
  isActionPending: boolean;
}) {
  const theme = useTheme();
  const { shelter } = assignment;
  const typeLabel = SHELTER_TYPE_LABELS[shelter.shelterType] ?? shelter.shelterType;

  return (
    <Card mode="outlined" style={styles.card}>
      <Card.Title
        title={shelter.name || typeLabel}
        subtitle={shelter.name ? typeLabel : undefined}
        left={(props) => (
          <View
            style={[styles.iconCircle, { backgroundColor: theme.colors.tertiaryContainer }]}
            {...props}
          >
            <MaterialCommunityIcons name="home" size={20} color={theme.colors.tertiary} />
          </View>
        )}
      />
      <Card.Content>
        <View style={styles.detailRow}>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            Type
          </Text>
          <Text variant="bodyMedium">{typeLabel}</Text>
        </View>
        <View style={styles.detailRow}>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            Capacity
          </Text>
          <Text variant="bodyMedium">{shelter.maxOccupants}</Text>
        </View>
        <View style={styles.detailRow}>
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            Your Role
          </Text>
          <Text variant="bodyMedium">{assignment.isOwner ? 'Owner' : 'Member'}</Text>
        </View>
        {/* TODO: Fetch and display sheltermate names (needs backend to include member profiles in GET response) */}

        <View style={styles.buttonRow}>
          {assignment.isOwner && (
            <Button mode="contained" compact onPress={onInvite}>
              Invite Members
            </Button>
          )}
          {assignment.isOwner ? (
            <Button mode="outlined" compact onPress={onDelete} loading={isActionPending}>
              Delete Shelter
            </Button>
          ) : (
            <Button mode="outlined" compact onPress={onLeave} loading={isActionPending}>
              Leave Shelter
            </Button>
          )}
        </View>
      </Card.Content>
    </Card>
  );
}

function InvitationCard({
  invitation,
  onAccept,
  onDecline,
  isPending,
}: {
  invitation: MyAssignment;
  onAccept: () => void;
  onDecline: () => void;
  isPending: boolean;
}) {
  const theme = useTheme();
  const typeLabel = SHELTER_TYPE_LABELS[invitation.shelter.shelterType];

  return (
    <View style={[styles.invitationCard, { borderColor: theme.colors.outlineVariant }]}>
      <Text variant="titleSmall">{invitation.shelter.name || typeLabel}</Text>
      {invitation.shelter.name && (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {typeLabel}
        </Text>
      )}
      <View style={styles.buttonRow}>
        <Button mode="contained" compact onPress={onAccept} loading={isPending}>
          Accept
        </Button>
        <Button mode="outlined" compact onPress={onDecline} loading={isPending}>
          Decline
        </Button>
      </View>
    </View>
  );
}

function ShelterListCard({
  shelter,
  onJoin,
  isJoining,
}: {
  shelter: ShelterListItem;
  onJoin: () => void;
  isJoining: boolean;
}) {
  const theme = useTheme();
  const typeLabel = SHELTER_TYPE_LABELS[shelter.shelterType];
  const isFull = shelter.currentOccupants >= shelter.maxOccupants;

  return (
    <View style={[styles.shelterListItem, { borderColor: theme.colors.outlineVariant }]}>
      <View style={styles.flex1}>
        <Text variant="titleSmall">{shelter.name || typeLabel}</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {typeLabel} · {shelter.currentOccupants}/{shelter.maxOccupants} occupants
        </Text>
      </View>
      <Button mode="outlined" compact onPress={onJoin} disabled={isFull} loading={isJoining}>
        {isFull ? 'Full' : 'Join'}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  flex1: { flex: 1 },
  scrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 48,
  },
  card: {
    marginBottom: 4,
  },
  cardContentGap: {
    gap: 8,
  },
  ctaContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  invitationCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  shelterListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 12,
    gap: 12,
  },
});
