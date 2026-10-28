import { memo } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { useTheme } from 'react-native-paper';
import type { DirectoryMember } from '@/types/directory';
import { MemoizedMemberRow } from './member-row';

const MemberList = memo(function MemberList({
  data,
  isRefetching,
  refetch,
  onEndReached,
  isLoading,
}: {
  data: DirectoryMember[] | undefined;
  isRefetching: boolean;
  refetch: () => void;
  onEndReached: () => void;
  isLoading: boolean;
}) {
  const { colors } = useTheme();
  return (
    <FlatList
      style={styles.flex1}
      data={data ?? []}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <MemoizedMemberRow member={item} />}
      refreshing={isRefetching}
      onRefresh={refetch}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.3}
      initialNumToRender={15}
      ListEmptyComponent={
        isLoading ? (
          <View style={styles.loadingCenter}>
            <ActivityIndicator size="small" />
          </View>
        ) : (
          <View style={styles.emptyCenter}>
            <Text style={styles.emptyTitle}>No members found</Text>
            <Text style={[styles.emptyMessage, { color: colors.onSurfaceVariant }]}>
              Try a different search or filter.
            </Text>
          </View>
        )
      }
    />
  );
});

export { MemberList };
export default MemberList;

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  loadingCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '600',
    marginBottom: 4,
  },
  emptyMessage: {
    fontSize: 15,
  },
});
