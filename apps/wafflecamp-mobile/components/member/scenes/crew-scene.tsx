import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  IconButton,
  Searchbar,
  Text,
  useTheme,
} from 'react-native-paper';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { MEMBER_SCENE_TEST_IDS } from '@/constants/member-shell-automation';
import { type DirectoryFilters, useInfiniteDirectory } from '@/hooks/use-directory';
import { useProfile } from '@/hooks/use-profile';
import { brandColors } from '@/lib/colors';
import { stampedColors } from '@/lib/design-tokens';
import { memberDisplayInitials } from '@/lib/member-initials';
import { fontFamily } from '@/lib/paper-fonts';
import type { CampTheme } from '@/lib/theme/colors';
import { StampedChipRow } from '../stamped-chip';
import { memberShellBackground } from './shell-background';

type CrewFilter = 'all' | 'attending' | 'nearby';
type ViewMode = 'list' | 'grid';

const FILTER_OPTIONS: ReadonlyArray<readonly [CrewFilter, string]> = [
  ['all', 'All'],
  ['attending', 'Attending'],
  ['nearby', 'Near me'],
] as const;

interface CrewMember {
  id: string;
  name?: string;
  playaName?: string;
  homeCity?: string;
  profilePhotoUrl?: string;
  isAttendingThisYear?: boolean;
}

function crewMemberAccessibilityLabel(member: CrewMember): string {
  const parts = [member.name ?? 'Member'];
  if (member.playaName) {
    parts.push(`Playa name ${member.playaName}`);
  }
  if (member.homeCity) {
    parts.push(member.homeCity);
  }

  return parts.join(', ');
}

function CrewAvatar({ member, size = 44 }: { member: CrewMember; size?: number }) {
  const theme = useTheme<CampTheme>();
  const borderColor = theme.dark ? theme.colors.outline : brandColors.ink;
  const isAttending = !!member.isAttendingThisYear;
  const surfaceBg = memberShellBackground(theme);
  // Yellow tile background in light mode → ink. PrimaryContainer in dark mode → onPrimaryContainer.
  const initialsColor = theme.dark ? theme.colors.onPrimaryContainer : brandColors.ink;

  return (
    <View style={[styles.avatarWrap, { width: size, height: size }]}>
      <View
        style={[
          styles.avatar,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderColor,
            backgroundColor: theme.dark
              ? theme.colors.primaryContainer
              : stampedColors.yellowBright,
          },
        ]}
      >
        {member.profilePhotoUrl ? (
          <Image
            source={{ uri: member.profilePhotoUrl }}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
          />
        ) : (
          <Text
            style={{
              color: initialsColor,
              fontFamily: fontFamily.display.bold,
              fontSize: size <= 44 ? 15 : 22,
            }}
          >
            {memberDisplayInitials(member.name)}
          </Text>
        )}
      </View>
      {isAttending && (
        <View
          style={[
            styles.attendingDot,
            {
              borderColor: surfaceBg,
              backgroundColor: brandColors.waffleApproved,
            },
          ]}
        />
      )}
    </View>
  );
}

function CrewRow({
  member,
  onPress,
  theme,
  accentDeep,
}: {
  member: CrewMember;
  onPress: () => void;
  theme: CampTheme;
  accentDeep: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={crewMemberAccessibilityLabel(member)}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: theme.colors.divider },
        pressed && { opacity: 0.5 },
      ]}
    >
      <CrewAvatar member={member} />
      <View style={styles.rowMeta}>
        <View style={styles.rowNameLine}>
          <Text
            variant="titleSmall"
            style={{ color: theme.colors.onSurface, fontWeight: '600' }}
            numberOfLines={1}
          >
            {member.name ?? 'Unknown'}
          </Text>
          {member.playaName ? (
            <Text style={[styles.playa, { color: accentDeep }]} numberOfLines={1}>
              "{member.playaName}"
            </Text>
          ) : null}
        </View>
        {member.homeCity ? (
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
            numberOfLines={1}
          >
            {member.homeCity}
          </Text>
        ) : null}
      </View>
      <MaterialCommunityIcons
        name="chevron-right"
        size={18}
        color={theme.colors.onSurfaceVariant}
      />
    </Pressable>
  );
}

function CrewGridCard({
  member,
  onPress,
  theme,
  accentDeep,
}: {
  member: CrewMember;
  onPress: () => void;
  theme: CampTheme;
  accentDeep: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={crewMemberAccessibilityLabel(member)}
      style={({ pressed }) => [
        styles.gridCard,
        {
          backgroundColor: theme.dark ? theme.colors.surface : stampedColors.cardCream,
          borderColor: theme.dark ? theme.colors.outlineVariant : '#0b0b0b14',
        },
        pressed && { opacity: 0.7 },
      ]}
    >
      <CrewAvatar member={member} size={64} />
      <Text
        variant="titleSmall"
        style={[styles.gridName, { color: theme.colors.onSurface }]}
        numberOfLines={1}
      >
        {member.name ?? 'Unknown'}
      </Text>
      {member.playaName ? (
        <Text style={[styles.gridPlaya, { color: accentDeep }]} numberOfLines={1}>
          "{member.playaName}"
        </Text>
      ) : null}
      {member.homeCity ? (
        <Text
          variant="bodySmall"
          style={{ color: theme.colors.onSurfaceVariant, marginTop: 4, fontSize: 11 }}
          numberOfLines={1}
        >
          {member.homeCity}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function CrewScene() {
  const theme = useTheme<CampTheme>();
  const shellBg = memberShellBackground(theme);
  const accentDeep = theme.dark ? theme.colors.primary : brandColors.wafflePrimaryText;
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filter, setFilter] = useState<CrewFilter>('all');
  const [view, setView] = useState<ViewMode>('list');
  const { data: profile } = useProfile();
  const myCity = profile?.homeCity;
  const visibleFilterOptions = useMemo(
    () => (myCity ? FILTER_OPTIONS : FILTER_OPTIONS.filter(([value]) => value !== 'nearby')),
    [myCity],
  );

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearch(searchInput), 300);
    return () => clearTimeout(timeout);
  }, [searchInput]);

  useEffect(() => {
    if (!myCity && filter === 'nearby') {
      setFilter('all');
    }
  }, [filter, myCity]);

  const filters = useMemo((): DirectoryFilters => {
    if (filter === 'attending') return { comingThisYear: true };
    if (filter === 'nearby' && myCity) return { homeCity: `%${myCity}%` };
    return {};
  }, [filter, myCity]);

  const {
    data,
    error,
    refetch,
    isLoading,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    dataUpdatedAt,
  } = useInfiniteDirectory(debouncedSearch, filters);

  const allMembers = useMemo<CrewMember[]>(
    () =>
      data?.pages.flatMap((page) =>
        page.members.map((m) => ({
          id: m.id,
          name: m.name ?? undefined,
          playaName: m.playaName ?? undefined,
          homeCity: m.homeCity ?? undefined,
          profilePhotoUrl: m.profilePhotoUrl ?? undefined,
          isAttendingThisYear: m.isAttendingThisYear ?? undefined,
        })),
      ) ?? [],
    [data?.pages],
  );
  const totalAttending = useMemo(
    () => allMembers.filter((m) => m.isAttendingThisYear).length,
    [allMembers],
  );

  const handleEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const onMemberPress = useCallback((id: string) => {
    router.push({ pathname: '/(member)/member/[id]', params: { id } });
  }, []);

  return (
    <View testID={MEMBER_SCENE_TEST_IDS.directory} style={{ flex: 1, backgroundColor: shellBg }}>
      <View style={[styles.pageHeader, { backgroundColor: shellBg }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.pageTitle, { color: theme.colors.onSurface }]}>The Crew</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
            {error && !data
              ? 'Crew unavailable'
              : hasNextPage
                ? `Showing ${allMembers.length}+ burners`
                : `${allMembers.length} burner${allMembers.length === 1 ? '' : 's'} · ${totalAttending} attending`}
          </Text>
        </View>
        <IconButton
          icon={view === 'list' ? 'view-grid-outline' : 'view-list-outline'}
          size={22}
          onPress={() => setView((v) => (v === 'list' ? 'grid' : 'list'))}
          accessibilityLabel={view === 'list' ? 'Switch to grid view' : 'Switch to list view'}
        />
      </View>

      <View style={styles.searchWrap}>
        <Searchbar
          placeholder="Search by name, playa name, or city"
          value={searchInput}
          onChangeText={setSearchInput}
          style={styles.searchbar}
        />
      </View>

      <StampedChipRow
        options={visibleFilterOptions}
        value={filter}
        onChange={setFilter}
        contentContainerStyle={styles.filterChipRow}
      />

      {error ? (
        <View style={styles.searchWrap}>
          <Text>
            {data
              ? 'Couldn’t refresh the Crew. Showing saved campmates.'
              : 'The Crew is unavailable.'}
          </Text>
          <Button onPress={() => void refetch()}>Retry Crew</Button>
        </View>
      ) : null}

      {isLoading ? (
        <View style={styles.scene}>
          <ActivityIndicator size="large" />
        </View>
      ) : !allMembers.length && !error ? (
        <View style={styles.scene}>
          <Text variant="bodyLarge" style={{ color: theme.colors.onSurfaceVariant }}>
            No burners found
          </Text>
        </View>
      ) : view === 'list' ? (
        <FlatList
          key="crew-directory-list"
          data={allMembers}
          keyExtractor={(item) => item.id}
          style={{ flex: 1 }}
          contentContainerStyle={styles.listContent}
          nestedScrollEnabled
          renderItem={({ item }) => (
            <CrewRow
              member={item}
              onPress={() => onMemberPress(item.id)}
              theme={theme}
              accentDeep={accentDeep}
            />
          )}
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            <View style={styles.listFooter}>
              <LastUpdatedLabel updatedAt={dataUpdatedAt} />
              {isFetchingNextPage ? <ActivityIndicator size="small" /> : null}
            </View>
          }
        />
      ) : (
        <FlatList
          key="crew-directory-grid"
          data={allMembers}
          keyExtractor={(item) => item.id}
          numColumns={2}
          style={{ flex: 1 }}
          contentContainerStyle={styles.gridContent}
          columnWrapperStyle={styles.gridColumn}
          nestedScrollEnabled
          renderItem={({ item }) => (
            <CrewGridCard
              member={item}
              onPress={() => onMemberPress(item.id)}
              theme={theme}
              accentDeep={accentDeep}
            />
          )}
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.3}
          ListFooterComponent={
            <View style={styles.listFooter}>
              <LastUpdatedLabel updatedAt={dataUpdatedAt} />
              {isFetchingNextPage ? <ActivityIndicator size="small" /> : null}
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scene: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 8,
    gap: 12,
  },
  pageTitle: {
    fontFamily: fontFamily.display.bold,
    fontSize: 32,
    letterSpacing: -0.5,
    lineHeight: 34,
  },
  searchWrap: {
    paddingHorizontal: 22,
    paddingTop: 4,
    paddingBottom: 12,
  },
  searchbar: {
    elevation: 0,
  },
  filterChipRow: {
    paddingBottom: 4,
  },
  listContent: {
    paddingHorizontal: 22,
    flexGrow: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
  },
  rowMeta: {
    flex: 1,
    minWidth: 0,
  },
  rowNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  playa: {
    fontFamily: fontFamily.display.semibold,
    fontStyle: 'italic',
    fontSize: 14,
  },
  avatarWrap: {
    position: 'relative',
    flexShrink: 0,
  },
  avatar: {
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  attendingDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  gridContent: {
    paddingHorizontal: 22,
    paddingBottom: 12,
    flexGrow: 1,
  },
  gridColumn: {
    gap: 10,
    marginBottom: 10,
  },
  gridCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  gridName: {
    marginTop: 8,
    textAlign: 'center',
    fontWeight: '600',
  },
  gridPlaya: {
    fontFamily: fontFamily.display.semibold,
    fontStyle: 'italic',
    fontSize: 13,
    marginTop: 2,
    textAlign: 'center',
  },
  listFooter: {
    paddingVertical: 16,
    alignItems: 'center' as const,
    gap: 8,
  },
});
