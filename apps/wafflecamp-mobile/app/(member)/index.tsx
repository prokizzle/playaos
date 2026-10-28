import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { BottomNavigation, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MemberShellNavProvider } from '@/components/member/member-shell-nav-context';
import { CampScene } from '@/components/member/scenes/camp-scene';
import { CrewScene } from '@/components/member/scenes/crew-scene';
import { HomeScene } from '@/components/member/scenes/home-scene';
import { PlanScene } from '@/components/member/scenes/plan-scene';
import { memberShellBackground } from '@/components/member/scenes/shell-background';
import {
  MEMBER_SHELL_ROOT_TEST_ID,
  MEMBER_TAB_TEST_IDS,
  normalizeMemberShellTabQuery,
} from '@/constants/member-shell-automation';
import { ShiftCalendarSyncEffect } from '@/hooks/use-shift-calendar-sync';
import { brandColors } from '@/lib/colors';
import { stampedColors, stampedShadow } from '@/lib/design-tokens';

const renderScene = BottomNavigation.SceneMap({
  home: HomeScene,
  directory: CrewScene,
  calendar: PlanScene,
  camp: CampScene,
});

const TAB_INDEX_BY_NAME: Record<string, number> = {
  home: 0,
  directory: 1,
  crew: 1,
  calendar: 2,
  plan: 2,
  camp: 3,
};

/** Canonical `tab` query values aligned with `TAB_INDEX_BY_NAME`. */
const TAB_PARAM_BY_INDEX = ['home', 'directory', 'plan', 'camp'] as const;

export default function MemberIndex() {
  const theme = useTheme();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [index, setIndex] = useState(0);
  const [routes] = useState([
    {
      key: 'home',
      title: 'Home',
      focusedIcon: 'home',
      unfocusedIcon: 'home-outline',
      testID: MEMBER_TAB_TEST_IDS.home,
    },
    {
      key: 'directory',
      title: 'Crew',
      focusedIcon: 'account-group',
      unfocusedIcon: 'account-group-outline',
      testID: MEMBER_TAB_TEST_IDS.directory,
    },
    {
      key: 'calendar',
      title: 'Plan',
      focusedIcon: 'calendar-star',
      unfocusedIcon: 'calendar-blank-outline',
      testID: MEMBER_TAB_TEST_IDS.calendar,
    },
    {
      key: 'camp',
      title: 'Camp',
      focusedIcon: 'tent',
      testID: MEMBER_TAB_TEST_IDS.camp,
    },
  ]);

  useEffect(() => {
    if (!tab || typeof tab !== 'string') return;
    const canonical = normalizeMemberShellTabQuery(tab);
    if (!canonical) return;
    const nextIndex = TAB_INDEX_BY_NAME[canonical];
    if (nextIndex !== undefined) setIndex(nextIndex);
  }, [tab]);

  useEffect(() => {
    const applyFromUrl = (url: string | null) => {
      if (!url) return;
      const parsed = Linking.parse(url);
      const raw = parsed.queryParams?.tab;
      const t = Array.isArray(raw) ? raw[0] : raw;
      if (typeof t !== 'string') return;
      const canonical = normalizeMemberShellTabQuery(t);
      if (!canonical) return;
      const nextIndex = TAB_INDEX_BY_NAME[canonical];
      if (nextIndex === undefined) return;
      setIndex(nextIndex);
      router.setParams({ tab: TAB_PARAM_BY_INDEX[nextIndex] });
    };

    void Linking.getInitialURL().then(applyFromUrl);
    const sub = Linking.addEventListener('url', ({ url }) => {
      applyFromUrl(url);
    });
    return () => sub.remove();
  }, []);

  const shellBg = memberShellBackground(theme);

  const goToPlanTab = useCallback(() => {
    setIndex(2);
    router.setParams({ tab: 'plan' });
  }, []);

  const onIndexChange = useCallback((nextIndex: number) => {
    setIndex(nextIndex);
    const tabKey = TAB_PARAM_BY_INDEX[nextIndex];
    if (tabKey) {
      router.setParams({ tab: tabKey });
    }
  }, []);

  return (
    <MemberShellNavProvider value={{ goToPlanTab }}>
      <ShiftCalendarSyncEffect />
      <SafeAreaView
        testID={MEMBER_SHELL_ROOT_TEST_ID}
        style={[styles.safeArea, { backgroundColor: shellBg }]}
        edges={['top']}
      >
        <BottomNavigation
          navigationState={{ index, routes }}
          onIndexChange={onIndexChange}
          renderScene={renderScene}
          barStyle={[
            styles.bar,
            {
              backgroundColor: shellBg,
              borderTopColor: theme.dark ? theme.colors.outlineVariant : '#0b0b0b14',
            },
          ]}
          activeColor={theme.dark ? stampedColors.yellowBright : brandColors.wafflePrimaryText}
          inactiveColor={theme.colors.onSurfaceVariant}
          activeIndicatorStyle={[
            styles.activeIndicator,
            theme.dark
              ? {
                  backgroundColor: theme.colors.primaryContainer,
                  borderColor: stampedColors.yellowBright,
                }
              : {
                  backgroundColor: stampedColors.yellowBright,
                  borderColor: brandColors.ink,
                  ...stampedShadow({ color: brandColors.ink, offset: 2, elevation: 2 }),
                },
          ]}
        />
      </SafeAreaView>
    </MemberShellNavProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  bar: {
    borderTopWidth: 1,
  },
  activeIndicator: {
    borderRadius: 10,
    borderWidth: 2,
  },
});
