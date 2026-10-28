import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Image } from 'expo-image';
import { type Href, router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Avatar, Text, useTheme } from 'react-native-paper';
import { MEMBER_SCENE_TEST_IDS } from '@/constants/member-shell-automation';
import { useProfile } from '@/hooks/use-profile';
import { CAMP_INFO_LINK_ROWS } from '@/lib/camp-info-links';
import { hexByteOpacity, rgbWithAlpha } from '@/lib/color-alpha';
import { brandColors } from '@/lib/colors';
import { sectionTitleText, stampedColors, stampedShadow } from '@/lib/design-tokens';
import { hrefKey } from '@/lib/href-key';
import { memberDisplayInitials } from '@/lib/member-initials';
import { fontFamily } from '@/lib/paper-fonts';
import type { CampTheme } from '@/lib/theme/colors';
import { memberShellBackground } from './shell-background';

interface SvcRow {
  title: string;
  icon: string;
  meta?: string;
  route: Href;
}

const SERVICES: ReadonlyArray<SvcRow> = [
  { title: 'Camp Readiness', icon: 'clipboard-check-outline', route: '/(member)/readiness' },
  { title: 'Shelter', icon: 'home-group', route: '/(member)/shelter' },
  { title: 'Bike Rentals', icon: 'bicycle', route: '/(member)/bikes' },
  { title: 'Payments', icon: 'credit-card-outline', route: '/(member)/payments' },
  { title: 'Documents', icon: 'file-sign', route: '/(member)/documents' },
] as const;

const PROFILE_LINKS: ReadonlyArray<SvcRow> = [
  { title: 'Edit Profile', icon: 'account-edit', route: '/(member)/profile/edit' },
  { title: 'Settings', icon: 'cog-outline', route: '/(member)/settings' },
] as const;

function toTitleCase(s: string): string {
  return s
    .trim()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function CampHero({ theme }: { theme: CampTheme }) {
  const isDark = theme.dark;
  const borderColor = isDark ? theme.colors.outline : brandColors.ink;
  // On the yellow tile (light mode) the foreground is fixed dark ink for contrast.
  // In dark mode the tile uses primaryContainer, so use onPrimaryContainer for legibility.
  const fg = isDark ? theme.colors.onPrimaryContainer : brandColors.ink;
  const subFg = isDark ? theme.colors.onPrimaryContainer : stampedColors.barkOnYellow;
  return (
    <Pressable
      onPress={() => router.push('/(member)/camp-info' as Href)}
      style={({ pressed }) => [
        styles.campHero,
        {
          backgroundColor: isDark ? theme.colors.primaryContainer : brandColors.countdownYellow,
          borderColor,
        },
        !isDark && styles.campHeroShadowLight,
        pressed && styles.campHeroPressed,
      ]}
    >
      <Image
        source={require('@/assets/images/camp/disco-ball.png')}
        style={styles.campHeroImage}
        contentFit="contain"
      />
      <View style={{ flex: 1 }}>
        <Text style={[styles.campHeroTitle, { color: fg }]}>Waffles & House</Text>
        <Text style={[styles.campHeroMeta, { color: subFg }]}>Camp information · est. 2022</Text>
        <Text variant="bodySmall" style={{ color: subFg }}>
          Burn discovery has retired. Your camp plans and shifts are still here.
        </Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={24} color={fg} />
    </Pressable>
  );
}

function ProfileCard({ theme }: { theme: CampTheme }) {
  const { data: profile } = useProfile();
  const initials = memberDisplayInitials(profile?.name);
  const displayName = (() => {
    if (!profile?.name) return 'Welcome';
    const parts = profile.name.split(' ').filter(Boolean);
    if (!profile.playaName) return profile.name;
    const first = parts[0] ?? profile.name;
    const last = parts.length > 1 ? parts[parts.length - 1] : '';
    return last ? `${first} "${profile.playaName}" ${last}` : `${first} "${profile.playaName}"`;
  })();
  const role = profile?.role ? toTitleCase(profile.role) : 'Member';

  const borderColor = theme.dark ? theme.colors.outline : theme.colors.borderSubtle;
  const initialsColor = theme.dark ? theme.colors.onPrimaryContainer : brandColors.ink;

  return (
    <View
      style={[
        styles.profileCard,
        {
          backgroundColor: theme.dark ? theme.colors.surface : stampedColors.cardCream,
          borderColor,
        },
      ]}
    >
      <View
        style={[
          styles.profileAvatarWrap,
          {
            borderColor: theme.dark ? theme.colors.outline : brandColors.ink,
            backgroundColor: theme.dark
              ? theme.colors.primaryContainer
              : stampedColors.yellowBright,
          },
        ]}
      >
        {profile?.profilePhotoUrl ? (
          <Image
            source={{ uri: profile.profilePhotoUrl }}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
          />
        ) : (
          <Avatar.Text
            size={52}
            label={initials}
            style={{ backgroundColor: 'transparent' }}
            labelStyle={{ color: initialsColor, fontFamily: fontFamily.display.bold }}
          />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.profileName, { color: theme.colors.onSurface }]} numberOfLines={1}>
          {displayName}
        </Text>
        <Text
          variant="bodySmall"
          style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
          numberOfLines={1}
        >
          {role}
        </Text>
      </View>
      <Pressable
        onPress={() => router.push('/(member)/profile/edit' as Href)}
        accessibilityRole="button"
        accessibilityLabel="Edit profile"
        style={({ pressed }) => [
          styles.editButton,
          {
            borderColor: theme.dark ? theme.colors.outline : '#0b0b0b26',
          },
          pressed && { opacity: 0.6 },
        ]}
      >
        <Text variant="labelMedium" style={{ color: theme.colors.onSurface, fontWeight: '600' }}>
          Edit
        </Text>
      </Pressable>
    </View>
  );
}

function ServiceList({ rows, theme }: { rows: ReadonlyArray<SvcRow>; theme: CampTheme }) {
  const cardBg = theme.dark ? theme.colors.surface : stampedColors.cardCream;
  const borderColor = theme.colors.borderSubtle;
  const dividerColor = theme.colors.divider;
  const accentDeep = theme.dark ? theme.colors.primary : brandColors.wafflePrimaryText;

  return (
    <View style={[styles.svcList, { backgroundColor: cardBg, borderColor }]}>
      {rows.map((row, i) => (
        <Pressable
          key={hrefKey(row.route)}
          accessibilityRole="button"
          accessibilityLabel={row.title}
          onPress={() => router.push(row.route)}
          style={({ pressed }) => [
            styles.svcRow,
            i < rows.length - 1 && { borderBottomColor: dividerColor, borderBottomWidth: 1 },
            pressed && { opacity: 0.6 },
          ]}
        >
          <View
            style={[
              styles.svcIcon,
              {
                backgroundColor: theme.dark
                  ? theme.colors.divider
                  : rgbWithAlpha(brandColors.wafflePrimary, hexByteOpacity('33')),
              },
            ]}
          >
            <MaterialCommunityIcons
              name={row.icon as keyof typeof MaterialCommunityIcons.glyphMap}
              size={20}
              color={theme.dark ? stampedColors.yellowBright : accentDeep}
            />
          </View>
          <Text style={[styles.svcTitle, { color: theme.colors.onSurface }]} numberOfLines={1}>
            {row.title}
          </Text>
          {row.meta ? (
            <Text
              variant="bodySmall"
              style={{ color: theme.colors.onSurfaceVariant, marginRight: 8 }}
              numberOfLines={1}
            >
              {row.meta}
            </Text>
          ) : null}
          <MaterialCommunityIcons
            name="chevron-right"
            size={20}
            color={theme.colors.onSurfaceVariant}
          />
        </Pressable>
      ))}
    </View>
  );
}

export function CampScene() {
  const theme = useTheme<CampTheme>();
  const shellBg = memberShellBackground(theme);

  return (
    <ScrollView
      testID={MEMBER_SCENE_TEST_IDS.camp}
      style={{ flex: 1, backgroundColor: shellBg }}
      contentContainerStyle={styles.content}
    >
      <View style={styles.pageHeader}>
        <Text style={[styles.pageTitle, { color: theme.colors.onSurface }]}>Camp HQ</Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
          Your services, info & profile
        </Text>
      </View>

      <CampHero theme={theme} />
      <ProfileCard theme={theme} />

      <Text
        style={[sectionTitleText, styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}
      >
        Services
      </Text>
      <ServiceList rows={SERVICES} theme={theme} />

      <Text
        style={[sectionTitleText, styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}
      >
        Your camp info
      </Text>
      <ServiceList rows={CAMP_INFO_LINK_ROWS} theme={theme} />

      <Text
        style={[sectionTitleText, styles.sectionTitle, { color: theme.colors.onSurfaceVariant }]}
      >
        Your info
      </Text>
      <ServiceList rows={PROFILE_LINKS} theme={theme} />

      <Text style={[styles.versionFooter, { color: theme.colors.onSurfaceVariant }]}>
        Waffles & House
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: 32,
  },
  pageHeader: {
    paddingHorizontal: 22,
    paddingTop: 14,
    paddingBottom: 8,
  },
  pageTitle: {
    fontFamily: fontFamily.display.bold,
    fontSize: 32,
    letterSpacing: -0.5,
    lineHeight: 34,
  },
  campHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: 22,
    marginTop: 8,
    marginBottom: 8,
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderRadius: 16,
    borderWidth: 2,
  },
  campHeroShadowLight: {
    ...stampedShadow({ color: brandColors.ink, offset: 3, elevation: 4 }),
  },
  campHeroPressed: {
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  campHeroImage: {
    width: 56,
    height: 56,
  },
  campHeroTitle: {
    fontFamily: fontFamily.display.bold,
    fontSize: 18,
    letterSpacing: -0.1,
  },
  campHeroMeta: {
    fontSize: 12.5,
    marginTop: 2,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 22,
    marginTop: 12,
    marginBottom: 8,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  profileAvatarWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileName: {
    fontFamily: fontFamily.display.bold,
    fontSize: 17,
  },
  editButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
  },
  sectionTitle: {
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 8,
  },
  svcList: {
    marginHorizontal: 22,
    marginBottom: 8,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  svcRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  svcIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  svcTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
  },
  versionFooter: {
    textAlign: 'center',
    fontSize: 11,
    letterSpacing: 0.5,
    paddingTop: 16,
    paddingBottom: 24,
    textTransform: 'uppercase',
  },
});
