import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { ImageBackground, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, useTheme } from 'react-native-paper';
import Animated, { FadeInDown, FadeOutUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import {
  CAMP_AMENITIES,
  CAMP_EVENTS,
  CAMP_OVERVIEW,
  DUES_TIERS,
  SHIFT_EXPECTATIONS,
} from '@/lib/content/camp-info';
import { R, S } from '@/lib/theme';
import type { CampThemeColors } from '@/lib/theme/colors';
import { formatCurrency } from '@/lib/utils';

const AUTH_BUTTON_MIN_HEIGHT = 52;

export default function ApplyInfoScreen() {
  const theme = useTheme();
  const campColors = theme.colors as unknown as CampThemeColors;
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});

  const toggleSection = (key: string) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: campColors.surfaceWarm }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.contentGap}>
          {/* Brand Logo */}
          <ImageBackground
            source={require('@/assets/images/camp/waffle-texture.png')}
            resizeMode="repeat"
            imageStyle={{ opacity: 0.08 }}
            style={styles.brandRow}
          >
            <Image
              source={require('@/assets/images/camp/acid-cat-9.jpg')}
              style={styles.brandMascot}
              contentFit="contain"
            />
            <Image
              source={require('@/assets/images/camp/logo.png')}
              style={styles.brandLogo}
              contentFit="contain"
            />
          </ImageBackground>

          {/* Building Photo */}
          <View style={styles.imageWrap}>
            <Image
              source={require('@/assets/images/camp/building.jpg')}
              style={{ width: '100%', height: 200 }}
              contentFit="cover"
              contentPosition="top"
            />
          </View>

          {/* Hero */}
          <Card mode="outlined">
            <Card.Content style={styles.heroContent}>
              <Text variant="headlineSmall" style={{ color: theme.colors.onSurface }}>
                {CAMP_OVERVIEW.tagline}
              </Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {CAMP_OVERVIEW.description}
              </Text>
            </Card.Content>
          </Card>

          {/* Camp Amenities */}
          <Text
            variant="titleLarge"
            style={[styles.sectionTitle, { color: theme.colors.onBackground }]}
          >
            Camp Amenities
          </Text>
          {CAMP_AMENITIES.map((amenity) => (
            <View key={amenity.name} style={styles.amenityRow}>
              <View
                style={[styles.amenityIcon, { backgroundColor: theme.colors.primaryContainer }]}
              >
                <IconSymbol
                  name={amenity.icon as IconSymbolName}
                  size={16}
                  color={theme.colors.secondary}
                />
              </View>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {amenity.name}
              </Text>
            </View>
          ))}

          {/* Camp Events (collapsible) */}
          <Pressable
            onPress={() => toggleSection('events')}
            style={styles.collapsibleHeader}
            accessibilityRole="button"
            accessibilityState={{ expanded: !!expandedSections.events }}
          >
            <Text variant="titleLarge" style={{ color: theme.colors.onBackground }}>
              Events
            </Text>
            <Icon
              source={expandedSections.events ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={theme.colors.onSurfaceVariant}
            />
          </Pressable>
          {expandedSections.events && (
            <Animated.View
              entering={FadeInDown.duration(240)}
              exiting={FadeOutUp.duration(180)}
              style={styles.contentGap}
            >
              {CAMP_EVENTS.map((event) => (
                <Card key={event.name} style={styles.card} mode="outlined">
                  <Card.Title title={event.name} subtitle={event.day} />
                  <Card.Content>
                    <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                      {event.description}
                    </Text>
                  </Card.Content>
                </Card>
              ))}
            </Animated.View>
          )}

          {/* Contributing (collapsible) */}
          <Pressable
            onPress={() => toggleSection('contributing')}
            style={styles.collapsibleHeader}
            accessibilityRole="button"
            accessibilityState={{ expanded: !!expandedSections.contributing }}
          >
            <Text variant="titleLarge" style={{ color: theme.colors.onBackground }}>
              Contributing
            </Text>
            <Icon
              source={expandedSections.contributing ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={theme.colors.onSurfaceVariant}
            />
          </Pressable>
          {expandedSections.contributing && (
            <Animated.View
              entering={FadeInDown.duration(240)}
              exiting={FadeOutUp.duration(180)}
              style={styles.contentGap}
            >
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                {SHIFT_EXPECTATIONS.summary}
              </Text>
              {SHIFT_EXPECTATIONS.requirements.map((req) => (
                <Card key={req.name} style={styles.card} mode="outlined">
                  <Card.Title title={req.name} subtitle={req.duration} />
                  <Card.Content>
                    <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                      {req.description}
                    </Text>
                  </Card.Content>
                </Card>
              ))}
            </Animated.View>
          )}

          {/* Camp Dues (collapsible) */}
          <Pressable
            onPress={() => toggleSection('dues')}
            style={styles.collapsibleHeader}
            accessibilityRole="button"
            accessibilityState={{ expanded: !!expandedSections.dues }}
          >
            <Text variant="titleLarge" style={{ color: theme.colors.onBackground }}>
              Camp Dues
            </Text>
            <Icon
              source={expandedSections.dues ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={theme.colors.onSurfaceVariant}
            />
          </Pressable>
          {expandedSections.dues && (
            <Animated.View
              entering={FadeInDown.duration(240)}
              exiting={FadeOutUp.duration(180)}
              style={styles.contentGap}
            >
              {DUES_TIERS.map((tier) => (
                <Card key={tier.id} style={styles.card} mode="outlined">
                  <Card.Title title={tier.name} subtitle={formatCurrency(tier.amount)} />
                  <Card.Content>
                    <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                      {tier.guideline}
                    </Text>
                  </Card.Content>
                </Card>
              ))}
            </Animated.View>
          )}

          {/* CTA */}
          <Button
            mode="contained"
            onPress={() => router.push('/(auth)/apply-requirements')}
            contentStyle={styles.buttonContent}
          >
            Apply Now
          </Button>

          {/* Returning users */}
          <Pressable
            onPress={() => router.push('/(auth)/sign-in')}
            style={styles.signInLink}
            accessibilityRole="link"
            accessibilityLabel="Sign in to existing account"
          >
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              Already have an account?{' '}
              <Text
                variant="bodyMedium"
                style={{ fontWeight: '600', color: theme.colors.onBackground }}
              >
                Sign in
              </Text>
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    padding: S.xl,
    gap: S.lg,
  },
  contentGap: {
    gap: S.lg,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: S.sm,
  },
  brandMascot: {
    width: 80,
    height: 80,
  },
  brandLogo: {
    width: 120,
    height: 52,
    marginLeft: -8,
  },
  imageWrap: {
    borderRadius: R.xl,
    overflow: 'hidden',
  },
  heroContent: {
    gap: S.sm,
  },
  sectionTitle: {
    marginTop: S.sm,
  },
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amenityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.md,
  },
  amenityIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    marginBottom: 4,
  },
  signInLink: {
    alignItems: 'center',
    paddingVertical: S.md,
  },
  buttonContent: {
    minHeight: AUTH_BUTTON_MIN_HEIGHT,
  },
});
