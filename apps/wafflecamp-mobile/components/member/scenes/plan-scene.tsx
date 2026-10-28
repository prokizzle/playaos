import { Image } from 'expo-image';
import { groupBy } from 'lodash-es';
import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text, useTheme } from 'react-native-paper';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { MEMBER_SCENE_TEST_IDS } from '@/constants/member-shell-automation';
import { useImportantDates } from '@/hooks/use-important-dates';
import { useMyShifts } from '@/hooks/use-shifts';
import { brandColors } from '@/lib/colors';
import { eyebrowText, stampedColors, stampedShadow } from '@/lib/design-tokens';
import { fontFamily } from '@/lib/paper-fonts';
import type { CampTheme } from '@/lib/theme/colors';
import { StampedChipRow } from '../stamped-chip';
import { memberShellBackground } from './shell-background';

type PlanFilter = 'all' | 'shifts' | 'events';
type PlanItemType = 'shift' | 'event';

interface PlanItem {
  id: string;
  date: string;
  time?: string;
  title: string;
  sub?: string;
  type: PlanItemType;
}

const FILTER_OPTIONS: ReadonlyArray<readonly [PlanFilter, string]> = [
  ['all', 'All'],
  ['shifts', 'My shifts'],
  ['events', 'Events'],
] as const;

/** ISO dates YYYY-MM-DD; range matches the filtered agenda (min → max). */
function buildHeroRangeLabel(isoDates: string[]): string {
  if (isoDates.length === 0) return '';
  const sorted = [...isoDates].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) {
    const day = new Date(`${first}T12:00:00`);
    return day
      .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      .toUpperCase();
  }
  const start = new Date(`${first}T12:00:00`);
  const end = new Date(`${last}T12:00:00`);
  const sameMonth =
    start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  const startStr = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const endStr = sameMonth
    ? end.toLocaleDateString('en-US', { day: 'numeric' })
    : end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${startStr} – ${endStr}, ${end.getFullYear()}`.toUpperCase();
}

function formatDayHeader(dateStr: string): {
  dayNum: string;
  weekday: string;
  full: string;
  rel: string;
} {
  // Anchor both 'date' and 'today' at local noon so the day delta is robust
  // across DST transitions (a midnight-anchored diff can come back ±1 day).
  const date = new Date(`${dateStr}T12:00:00`);
  const dayNum = date.getDate().toString();
  const weekday = date.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  const full = date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const ms = date.getTime() - today.getTime();
  const days = Math.round(ms / 86400000);
  let rel: string;
  if (days === 0) rel = 'Today';
  else if (days === 1) rel = 'Tomorrow';
  else if (days > 0 && days < 7) rel = `In ${days} days`;
  else if (days < 0) rel = 'Past';
  else rel = '';

  return { dayNum, weekday, full, rel };
}

function PlanDayHeader({ dateStr, theme }: { dateStr: string; theme: CampTheme }) {
  const { dayNum, weekday, full, rel } = formatDayHeader(dateStr);
  const borderColor = theme.dark ? theme.colors.outline : brandColors.ink;
  // Yellow tile in light mode → dark ink; primaryContainer in dark mode → onPrimaryContainer.
  const dayFg = theme.dark ? theme.colors.onPrimaryContainer : brandColors.ink;

  return (
    <View style={styles.dayHead}>
      <View
        style={[
          styles.dayNum,
          {
            backgroundColor: theme.dark
              ? theme.colors.primaryContainer
              : brandColors.countdownYellow,
            borderColor,
          },
          !theme.dark && styles.dayNumShadowLight,
        ]}
      >
        <Text style={[styles.dayNumNumber, { color: dayFg }]}>{dayNum}</Text>
        <Text style={[styles.dayNumWeek, { color: dayFg }]}>{weekday}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.dayLabel, { color: theme.colors.onSurface }]} numberOfLines={1}>
          {full}
        </Text>
        {rel ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            · {rel}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function PlanItemRow({
  item,
  theme,
  accentDeep,
}: {
  item: PlanItem;
  theme: CampTheme;
  accentDeep: string;
}) {
  const isShift = item.type === 'shift';
  const lineColor = theme.dark ? '#ffffff1a' : theme.colors.borderSubtle;
  const dotColor = isShift ? accentDeep : stampedColors.discoPink;
  const eyebrowColor = isShift ? accentDeep : stampedColors.discoPink;

  return (
    <View style={styles.planItemWrap}>
      <View style={[styles.planItemLine, { backgroundColor: lineColor }]} />
      <View
        style={[
          styles.planItemDot,
          {
            backgroundColor: dotColor,
            borderColor: dotColor,
          },
        ]}
      />
      <View
        style={[
          styles.planItemCard,
          {
            backgroundColor: theme.dark ? theme.colors.surface : stampedColors.cardCream,
            borderColor: theme.colors.borderSubtle,
          },
        ]}
      >
        <Text style={[eyebrowText, { color: eyebrowColor }]}>
          {item.time ? `${item.time} · ` : ''}
          {item.type}
        </Text>
        <Text style={[styles.planItemTitle, { color: theme.colors.onSurface }]} numberOfLines={2}>
          {item.title}
        </Text>
        {item.sub ? (
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
            numberOfLines={2}
          >
            {item.sub}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export function PlanScene() {
  const theme = useTheme<CampTheme>();
  const shellBg = memberShellBackground(theme);
  const accentDeep = theme.dark ? theme.colors.primary : brandColors.wafflePrimaryText;
  const [filter, setFilter] = useState<PlanFilter>('all');
  const {
    data: shiftsData,
    error: shiftsError,
    isLoading: shiftsLoading,
    refetch: refetchShifts,
    dataUpdatedAt: shiftsUpdatedAt,
  } = useMyShifts();
  const {
    data: importantDates,
    error: datesError,
    isLoading: datesLoading,
    refetch: refetchDates,
    dataUpdatedAt: datesUpdatedAt,
  } = useImportantDates();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([refetchShifts(), refetchDates()]);
    } finally {
      setRefreshing(false);
    }
  }, [refetchShifts, refetchDates]);

  const grouped = useMemo(() => {
    const items: PlanItem[] = [];

    for (const s of shiftsData?.shifts ?? []) {
      const time = s.startTime && s.endTime ? `${s.startTime} – ${s.endTime}` : undefined;
      items.push({
        id: `shift-${s.id}`,
        date: s.date,
        time,
        title: s.type?.name ?? 'Shift',
        type: 'shift',
      });
    }

    for (const d of importantDates ?? []) {
      items.push({
        id: `event-${d.id}`,
        date: d.date,
        title: d.title,
        type: 'event',
      });
    }

    items.sort((a, b) => a.date.localeCompare(b.date));
    return groupBy(items, 'date');
  }, [shiftsData, importantDates]);

  const isLoading = shiftsLoading || datesLoading;
  const calendarUpdatedAt = Math.max(shiftsUpdatedAt || 0, datesUpdatedAt || 0) || undefined;

  const { visibleDates, heroLabel } = useMemo(() => {
    const dateKeys = Object.keys(grouped);
    const visibleDates = dateKeys
      .map((dateStr) => {
        const items = grouped[dateStr].filter((it) => {
          if (filter === 'shifts') return it.type === 'shift';
          if (filter === 'events') return it.type === 'event';
          return true;
        });
        return { dateStr, items };
      })
      .filter((d) => d.items.length > 0);

    return {
      visibleDates,
      heroLabel: buildHeroRangeLabel(visibleDates.map((d) => d.dateStr)),
    };
  }, [grouped, filter]);

  if (isLoading && !shiftsData && !importantDates) {
    return (
      <View
        testID={MEMBER_SCENE_TEST_IDS.plan}
        style={[styles.scene, { backgroundColor: shellBg }]}
      >
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <ScrollView
      testID={MEMBER_SCENE_TEST_IDS.plan}
      style={{ flex: 1, backgroundColor: shellBg }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <View style={styles.pageHeader}>
        <Text style={[styles.pageTitle, { color: theme.colors.onSurface }]}>Your Week</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
          Shifts, events, and key dates
        </Text>
      </View>

      <View style={styles.heroWrap}>
        <Image
          source={require('@/assets/images/camp/waffolympics.jpg')}
          style={styles.heroImage}
          contentFit="cover"
        />
        <View style={styles.heroScrim} pointerEvents="none">
          {heroLabel ? (
            <Text style={[styles.heroLabel, { color: stampedColors.yellowBright }]}>
              {heroLabel}
            </Text>
          ) : null}
          <Text style={styles.heroTitle}>The week of waffles</Text>
        </View>
      </View>

      <StampedChipRow options={FILTER_OPTIONS} value={filter} onChange={setFilter} />

      <View style={styles.lastUpdatedWrap}>
        <LastUpdatedLabel updatedAt={calendarUpdatedAt} />
      </View>

      {shiftsError ? (
        <View style={styles.lastUpdatedWrap}>
          <Text>
            {shiftsData
              ? 'Couldn’t refresh shifts. Showing saved assignments.'
              : 'Your shifts are unavailable.'}
          </Text>
          <Button onPress={() => void refetchShifts()}>Retry shifts</Button>
        </View>
      ) : null}
      {datesError ? (
        <View style={styles.lastUpdatedWrap}>
          <Text>
            {importantDates
              ? 'Couldn’t refresh camp dates. Showing saved dates.'
              : 'Camp dates are unavailable.'}
          </Text>
          <Button onPress={() => void refetchDates()}>Retry camp dates</Button>
        </View>
      ) : null}

      {visibleDates.length === 0 && !shiftsError && !datesError ? (
        <View style={styles.emptyState}>
          <Text variant="bodyLarge" style={{ color: theme.colors.onSurfaceVariant }}>
            No upcoming shifts or events
          </Text>
        </View>
      ) : (
        visibleDates.map(({ dateStr, items }) => (
          <View key={dateStr} style={styles.day}>
            <PlanDayHeader dateStr={dateStr} theme={theme} />
            {items.map((item) => (
              <PlanItemRow key={item.id} item={item} theme={theme} accentDeep={accentDeep} />
            ))}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scene: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingBottom: 32,
  },
  pageHeader: {
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 12,
  },
  pageTitle: {
    fontFamily: fontFamily.display.bold,
    fontSize: 32,
    letterSpacing: -0.5,
    lineHeight: 34,
  },
  heroWrap: {
    marginHorizontal: 22,
    marginBottom: 16,
    borderRadius: 16,
    overflow: 'hidden',
    height: 128,
    position: 'relative',
  },
  heroImage: {
    ...StyleSheet.absoluteFill,
  },
  heroScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingVertical: 14,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  heroLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  heroTitle: {
    fontFamily: fontFamily.display.bold,
    fontSize: 22,
    color: '#ffffff',
    marginTop: 4,
    letterSpacing: -0.2,
  },
  lastUpdatedWrap: {
    paddingHorizontal: 22,
    paddingBottom: 4,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 64,
  },
  day: {
    paddingHorizontal: 22,
    marginBottom: 18,
  },
  dayHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  dayNum: {
    width: 38,
    height: 38,
    borderWidth: 2,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumShadowLight: {
    ...stampedShadow({ color: brandColors.ink, offset: 2, elevation: 2 }),
  },
  dayNumNumber: {
    fontFamily: fontFamily.display.bold,
    fontSize: 16,
    lineHeight: 16,
  },
  dayNumWeek: {
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: 1,
  },
  dayLabel: {
    fontFamily: fontFamily.display.bold,
    fontSize: 17,
  },
  planItemWrap: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginLeft: 18,
    paddingLeft: 24,
    paddingBottom: 12,
    position: 'relative',
  },
  planItemLine: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 2,
  },
  planItemDot: {
    position: 'absolute',
    left: -5,
    top: 14,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  planItemCard: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  planItemTitle: {
    fontFamily: fontFamily.display.bold,
    fontSize: 16,
    marginTop: 4,
    letterSpacing: -0.05,
  },
});
