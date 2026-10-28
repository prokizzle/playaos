import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Avatar,
  Button,
  Card,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { useInfiniteDirectory } from '@/hooks/use-directory';
import { useInviteToShelter } from '@/hooks/use-shelter';

export default function InviteShelterScreen() {
  const theme = useTheme();
  const { shelterId } = useLocalSearchParams<{ shelterId: string }>();
  const [search, setSearch] = useState('');
  const [invitedIds, setInvitedIds] = useState<Set<string>>(new Set());
  const trimmedSearch = search.trim();
  const searchEnabled = trimmedSearch.length >= 2;
  const {
    data,
    isLoading,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isRefetching,
  } = useInfiniteDirectory(trimmedSearch, {}, searchEnabled);
  const invite = useInviteToShelter();

  const members = useMemo(
    () => (searchEnabled ? (data?.pages.flatMap((page) => page.members) ?? []) : []),
    [data?.pages, searchEnabled],
  );

  const handleEndReached = useCallback(() => {
    if (searchEnabled && hasNextPage && !isFetchingNextPage) fetchNextPage();
  }, [searchEnabled, hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Keep `onRefresh` referentially stable across renders. Toggling it between
  // a function and `undefined` triggers a React Native bug
  // (facebook/react-native#23963) that unmounts every list row.
  const handleRefresh = useCallback(() => {
    if (searchEnabled) refetch();
  }, [searchEnabled, refetch]);

  const handleInvite = useCallback(
    (userId: string, name: string) => {
      if (!shelterId) return;
      Alert.alert('Invite Member', `Invite ${name} to your shelter?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Invite',
          onPress: async () => {
            try {
              await invite.mutateAsync({ shelterId, inviteeUserId: userId });
              setInvitedIds((prev) => new Set(prev).add(userId));
            } catch {
              // Error handled in hook
            }
          },
        },
      ]);
    },
    [invite, shelterId],
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <View style={styles.searchContainer}>
        <TextInput
          mode="outlined"
          label="Search members"
          value={search}
          onChangeText={setSearch}
          placeholder="Search by name..."
          autoCapitalize="none"
          left={<TextInput.Icon icon="magnify" />}
        />
      </View>

      {searchEnabled && error && members.length === 0 ? (
        <QueryErrorState
          error={error}
          context="shelter-invite-search"
          fallback="We couldn’t search members. Please try again."
          onRetry={() => refetch()}
        />
      ) : (
        <FlatList
          data={members}
          keyExtractor={(item) => item.id}
          style={styles.flex1}
          contentContainerStyle={styles.listContent}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.3}
          refreshing={searchEnabled && isRefetching && !isFetchingNextPage}
          onRefresh={handleRefresh}
          initialNumToRender={15}
          renderItem={({ item: member }) => {
            const alreadyInvited = invitedIds.has(member.id);
            return (
              <Card mode="outlined" style={styles.memberCard}>
                <Card.Content>
                  <View style={styles.memberRow}>
                    <Avatar.Icon
                      size={40}
                      icon="account"
                      style={{ backgroundColor: theme.colors.tertiaryContainer }}
                      color={theme.colors.tertiary}
                    />
                    <View style={styles.flex1}>
                      <Text variant="titleSmall">
                        {member.playaName || member.name || 'Member'}
                      </Text>
                      {member.homeCity && (
                        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                          {member.homeCity}
                        </Text>
                      )}
                    </View>
                    <Button
                      mode={alreadyInvited ? 'outlined' : 'contained'}
                      compact
                      onPress={() =>
                        handleInvite(member.id, member.playaName || member.name || 'this member')
                      }
                      disabled={alreadyInvited}
                      loading={invite.isPending && invite.variables?.inviteeUserId === member.id}
                    >
                      {alreadyInvited ? 'Invited' : 'Invite'}
                    </Button>
                  </View>
                </Card.Content>
              </Card>
            );
          }}
          ListEmptyComponent={
            !searchEnabled ? (
              <Text
                variant="bodyMedium"
                style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}
              >
                Start typing to search for members
              </Text>
            ) : isLoading ? (
              <View style={styles.center}>
                <ActivityIndicator size="large" />
              </View>
            ) : (
              <Text
                variant="bodyMedium"
                style={[styles.emptyText, { color: theme.colors.onSurfaceVariant }]}
              >
                No members found
              </Text>
            )
          }
          ListFooterComponent={
            isFetchingNextPage ? (
              <View style={styles.footer}>
                <ActivityIndicator size="small" />
              </View>
            ) : searchEnabled && error && members.length > 0 ? (
              <View style={styles.footer}>
                <Text variant="bodySmall" style={{ color: theme.colors.error }}>
                  Couldn't load more members.
                </Text>
                <Button mode="text" compact onPress={() => fetchNextPage()} style={styles.mtSm}>
                  Try again
                </Button>
              </View>
            ) : null
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  searchContainer: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  listContent: {
    padding: 16,
    gap: 8,
    paddingBottom: 48,
    flexGrow: 1,
  },
  memberCard: {
    marginBottom: 4,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  emptyText: {
    textAlign: 'center',
    paddingTop: 32,
  },
  mtSm: {
    marginTop: 8,
  },
  footer: {
    paddingVertical: 16,
    alignItems: 'center',
  },
});
