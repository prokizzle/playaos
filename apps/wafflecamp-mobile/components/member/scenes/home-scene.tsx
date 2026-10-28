import { Image, type ImageSource } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {
  ActivityIndicator,
  Avatar,
  Badge,
  IconButton,
  ProgressBar,
  Surface,
  Text,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { SectionError } from '@/components/member/dashboard/section-error';
import { useMemberShellNav } from '@/components/member/member-shell-nav-context';
import { MEMBER_SCENE_TEST_IDS } from '@/constants/member-shell-automation';
import { useDashboard } from '@/hooks/use-dashboard';
import { CATEGORY_LABELS, type FeedCard, useFeedCards } from '@/hooks/use-feed-cards';
import { useImportantDates } from '@/hooks/use-important-dates';
import { useUnreadCount } from '@/hooks/use-notifications';
import { useProfile } from '@/hooks/use-profile';
import { nextBurnCountdown } from '@/lib/burn-countdown';
import { brandColors } from '@/lib/colors';
import { eyebrowText, stampedColors, stampedShadow, stampedSurface } from '@/lib/design-tokens';
import { upcomingCampDates } from '@/lib/home-dates';
import { memberDisplayInitials } from '@/lib/member-initials';
import { fontFamily } from '@/lib/paper-fonts';
import { memberShellBackground } from './shell-background';

interface HomeCard extends FeedCard {
  label?: string;
}

/** Pinned images for cards that have a naturally relevant image */
const PINNED_IMAGES: Record<string, ReturnType<typeof require>> = {
  documents: require('@/assets/images/camp/application-cat.png'),
  dues: require('@/assets/images/camp/fancy-cat.png'),
  shelter: require('@/assets/images/camp/cat-crowd.png'),
  'camp-info': require('@/assets/images/camp/waffle-kitten.jpg'),
  meownual: require('@/assets/images/camp/laser-cat.png'),
};

function BurnCountdownTile({ onPress }: { onPress: () => void }) {
  const theme = useTheme();
  const { data: importantDates } = useImportantDates();
  const { days, monthDay, nextEvent } = useMemo(
    () => nextBurnCountdown(importantDates),
    [importantDates],
  );

  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 8000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const isDark = theme.dark;
  const borderColor = isDark ? theme.colors.outline : brandColors.ink;
  const foreground = isDark ? theme.colors.onPrimaryContainer : brandColors.ink;
  const subForeground = isDark ? theme.colors.onPrimaryContainer : stampedColors.barkOnYellow;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={
        days == null
          ? 'Burn date not confirmed. Open Plan.'
          : `Days to Burn: ${days}. Opens ${monthDay}.${nextEvent ? ` Next: ${nextEvent}.` : ''}`
      }
      style={({ pressed }) => [
        styles.countdownTile,
        {
          backgroundColor: isDark ? theme.colors.primaryContainer : brandColors.countdownYellow,
          borderColor,
        },
        !isDark && styles.countdownTileShadowLight,
        isDark && styles.countdownTileShadowDark,
        pressed && styles.countdownPressed,
      ]}
    >
      <Animated.View style={{ transform: [{ rotate }] }}>
        <Image
          source={require('@/assets/images/camp/disco-ball.png')}
          style={styles.countdownBall}
          contentFit="contain"
        />
      </Animated.View>
      <View style={styles.countdownBody}>
        <Text variant="labelSmall" style={[styles.countdownEyebrow, { color: foreground }]}>
          {days == null ? 'Camp horizon' : 'Days to Burn'}
        </Text>
        <View style={styles.countdownBigRow}>
          <Text style={[styles.countdownNumber, { color: foreground }]}>{days ?? '—'}</Text>
          <Text variant="titleSmall" style={[styles.countdownSideNote, { color: subForeground }]}>
            {monthDay ? `· opens ${monthDay}` : 'Burn date not confirmed'}
          </Text>
        </View>
        {nextEvent && (
          <Text
            variant="bodySmall"
            style={{ color: subForeground, marginTop: 4 }}
            numberOfLines={2}
          >
            Next: {nextEvent}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

export function HomeScene() {
  const theme = useTheme();
  const memberShellNav = useMemberShellNav();
  const shellBg = memberShellBackground(theme);
  const { dataUpdatedAt } = useDashboard();
  const { data: profile } = useProfile();
  const { cards, isLoading, error, refetch } = useFeedCards();
  const { data: importantDates, error: datesError, refetch: refetchDates } = useImportantDates();
  const { data: unreadCount, error: inboxError, refetch: refetchInbox } = useUnreadCount();
  const preparation = cards.filter(
    (card) => card.category !== 'community' && card.category !== 'shift',
  );
  const pending = preparation.filter((card) => !card.complete);
  const primary = pending.find((card) => !card.unavailable);
  const completed = preparation.filter((card) => card.complete);
  const [showCompleted, setShowCompleted] = useState(false);
  const openPlan = () => {
    if (memberShellNav) memberShellNav.goToPlanTab();
    else router.setParams({ tab: 'plan' });
  };
  const campDates: HomeCard[] = upcomingCampDates(importantDates).map((date) => ({
    id: `camp-date-${date.id}`,
    label: 'Camp date',
    category: 'shift',
    title: date.title,
    subtitle: new Date(`${date.date}T12:00:00`).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }),
    onPress: openPlan,
  }));
  const groups = [
    {
      title: 'Next for you',
      cards: primary ? [primary, ...pending.filter((card) => card.id !== primary.id)] : pending,
    },
    {
      title: 'Coming up',
      cards: [...cards.filter((card) => card.category === 'shift'), ...campDates],
    },
    { title: 'Around camp', cards: cards.filter((card) => card.category === 'community') },
  ];
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([refetch(), refetchDates(), refetchInbox()]);
    } finally {
      setRefreshing(false);
    }
  }, [refetch, refetchDates, refetchInbox]);

  const initials = memberDisplayInitials(profile?.name);
  const playaName = profile?.playaName?.trim();
  const firstName = profile?.name?.trim().split(/\s+/).filter(Boolean)[0];
  const displayName = playaName || firstName || undefined;

  return (
    <View
      testID={MEMBER_SCENE_TEST_IDS.home}
      style={[styles.homeScroll, { backgroundColor: shellBg }]}
    >
      <Surface style={[styles.profileHeader, { backgroundColor: shellBg }]} elevation={0}>
        {profile?.profilePhotoUrl ? (
          <Avatar.Image
            size={44}
            source={{ uri: profile.profilePhotoUrl }}
            style={[
              styles.profileAvatar,
              { borderColor: theme.dark ? theme.colors.outline : brandColors.ink },
            ]}
          />
        ) : (
          <Avatar.Text
            size={44}
            label={initials}
            style={[
              styles.profileAvatar,
              { borderColor: theme.dark ? theme.colors.outline : brandColors.ink },
            ]}
          />
        )}
        <View style={styles.profileText}>
          <Text
            variant="labelSmall"
            style={[styles.greetingHi, { color: theme.colors.onSurfaceVariant }]}
          >
            Hey,
          </Text>
          <Text
            variant="headlineSmall"
            style={[styles.greetingName, { color: theme.colors.onSurface }]}
            numberOfLines={1}
          >
            {displayName ?? 'Welcome back'}
          </Text>
          {profile?.homeCity ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {profile.homeCity}
            </Text>
          ) : null}
        </View>
        <View>
          <IconButton
            icon="bell-outline"
            size={24}
            onPress={() => router.push('/(member)/inbox')}
          />
          {(unreadCount ?? 0) > 0 && (
            <Badge size={16} style={{ position: 'absolute', top: 4, right: 4 }}>
              {unreadCount}
            </Badge>
          )}
        </View>
      </Surface>

      <ScrollView
        contentContainerStyle={styles.homeContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <BurnCountdownTile onPress={openPlan} />
        {isLoading && <ActivityIndicator size="small" />}
        {error && (
          <SectionError
            message="Some preparation information couldn't load."
            onRetry={() => {
              void onRefresh();
            }}
          />
        )}
        {datesError && (
          <SectionError
            message="Camp dates couldn't refresh."
            onRetry={() => {
              void onRefresh();
            }}
          />
        )}
        {inboxError && (
          <SectionError
            message="Inbox count couldn't refresh."
            onRetry={() => {
              void onRefresh();
            }}
          />
        )}
        <LastUpdatedLabel updatedAt={dataUpdatedAt} label="Preparation snapshot" />
        {groups.map(
          (group) =>
            group.cards.length > 0 && (
              <View key={group.title}>
                <Text variant="titleMedium" style={styles.sectionHeading}>
                  {group.title}
                </Text>
                {group.cards.map((card) => renderCard(card))}
              </View>
            ),
        )}
        {completed.length > 0 && (
          <View>
            <TouchableRipple
              accessibilityRole="button"
              accessibilityState={{ expanded: showCompleted }}
              onPress={() => setShowCompleted(!showCompleted)}
            >
              <Text variant="titleMedium" style={styles.sectionHeading}>
                {`${completed.length} completed · ${showCompleted ? 'Hide' : 'View'}`}
              </Text>
            </TouchableRipple>
            {showCompleted && completed.map((card) => renderCard(card))}
          </View>
        )}
      </ScrollView>
    </View>
  );

  function renderCard(card: HomeCard) {
    const featured = card.id === primary?.id;
    return (
      <Surface
        key={card.id}
        style={[
          styles.card,
          theme.dark ? styles.cardStampedDark : styles.cardStampedLight,
          card.complete && styles.cardComplete,
        ]}
        elevation={0}
      >
        <TouchableRipple onPress={card.onPress} borderless style={styles.cardRipple}>
          <View>
            {featured && (
              <View>
                <Image
                  source={PINNED_IMAGES[card.id] as ImageSource}
                  style={styles.cardHeroImage}
                  contentFit="cover"
                />
              </View>
            )}
            <View style={styles.cardBody}>
              <Text
                variant="labelSmall"
                style={[
                  eyebrowText,
                  {
                    color: card.complete ? theme.colors.primary : theme.colors.onSurfaceVariant,
                  },
                ]}
              >
                {card.unavailable
                  ? 'Status unavailable'
                  : card.complete
                    ? 'Complete'
                    : (card.label ?? CATEGORY_LABELS[card.category])}
              </Text>
              <Text variant={featured ? 'titleLarge' : 'titleMedium'} style={styles.cardTitle}>
                {card.title}
              </Text>
              {card.subtitle ? (
                <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                  {card.subtitle}
                </Text>
              ) : null}
              {card.progress != null && !card.complete && (
                <ProgressBar progress={card.progress} style={styles.cardProgressBar} />
              )}
            </View>
          </View>
        </TouchableRipple>
      </Surface>
    );
  }
}

const styles = StyleSheet.create({
  sectionHeading: {
    marginTop: 8,
    marginBottom: 12,
  },
  scene: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  homeScroll: {
    flex: 1,
  },
  homeContent: {
    paddingHorizontal: 22,
    paddingBottom: 32,
  },
  greetingHi: {
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  greetingName: {
    marginTop: 2,
    fontFamily: fontFamily.display.bold,
  },
  profileAvatar: {
    borderWidth: 2,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingVertical: 12,
  },
  profileText: {
    marginLeft: 12,
    flex: 1,
  },
  countdownTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 16,
    marginTop: 4,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 2,
  },
  countdownTileShadowLight: {
    ...stampedShadow({ color: brandColors.ink, offset: 3, elevation: 4 }),
  },
  countdownTileShadowDark: {
    shadowColor: '#000000',
    shadowOffset: { width: 2, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 0,
    elevation: 4,
  },
  countdownPressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  countdownBall: {
    width: 56,
    height: 56,
  },
  countdownBody: {
    flex: 1,
    minWidth: 0,
  },
  countdownEyebrow: {
    letterSpacing: 1,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  countdownBigRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  countdownNumber: {
    fontFamily: fontFamily.display.bold,
    fontSize: 38,
    lineHeight: 40,
  },
  countdownSideNote: {
    flexShrink: 1,
  },
  cardRipple: {
    borderRadius: 12,
    overflow: 'hidden' as const,
  },
  cardComplete: {
    opacity: 0.6,
  },
  card: {
    borderRadius: 12,
    marginBottom: 18,
  },
  cardStampedLight: {
    ...stampedSurface(),
  },
  cardStampedDark: {
    backgroundColor: '#2b2520',
    borderWidth: 2,
    borderColor: stampedColors.yellowBright,
    ...stampedShadow({ color: stampedColors.yellowBright, offset: 3 }),
  },
  cardHeroImage: {
    width: '100%',
    aspectRatio: 1.5,
  },
  cardBody: {
    paddingHorizontal: 18,
    paddingVertical: 18,
    gap: 4,
  },
  cardTitle: {
    marginTop: 2,
  },
  cardProgressBar: {
    marginTop: 8,
    borderRadius: 4,
  },
});
