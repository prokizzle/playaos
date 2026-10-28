import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

const AUTH_BUTTON_MIN_HEIGHT = 52;
// These compact hero CTAs can wrap/grow vertically, but Paper label text
// truncates inside the available width at larger Dynamic Type multipliers.
const AUTH_BUTTON_MAX_FONT_SIZE_MULTIPLIER = 1.25;

export default function WelcomeScreen() {
  return (
    <View style={styles.screen}>
      {/* Full-bleed hero image */}
      <Image
        source={require('@/assets/images/camp/building.jpg')}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
      />

      {/* Gradient overlay — dark at bottom for text contrast */}
      <LinearGradient
        colors={['transparent', 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0.85)']}
        locations={[0, 0.4, 1]}
        style={StyleSheet.absoluteFill}
      />

      <SafeAreaView style={styles.safeArea}>
        {/* Top: Logo + Mascot */}
        <View style={styles.topSection}>
          <Image
            source={require('@/assets/images/camp/logo.png')}
            style={styles.logo}
            contentFit="contain"
          />
        </View>

        {/* Bottom: Text + CTAs */}
        <View style={styles.bottomSection}>
          <Text variant="headlineLarge" style={styles.headline}>
            Waffles & House
          </Text>
          <Text variant="bodyLarge" style={styles.subtitle}>
            Delicious waffles, bumping house music, and the friendliest camp on the playa.
          </Text>

          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, marginBottom: 4 }}>
            Dues from $995 · scholarships available
          </Text>
          <View style={styles.ctaGroup}>
            <Button
              mode="contained"
              onPress={() => router.push('/(auth)/apply-info')}
              contentStyle={styles.buttonContent}
              labelStyle={styles.buttonLabel}
              maxFontSizeMultiplier={AUTH_BUTTON_MAX_FONT_SIZE_MULTIPLIER}
            >
              Apply to Camp
            </Button>
            <Button
              mode="outlined"
              onPress={() => router.push('/(auth)/sign-in')}
              contentStyle={styles.buttonContent}
              labelStyle={styles.buttonLabel}
              maxFontSizeMultiplier={AUTH_BUTTON_MAX_FONT_SIZE_MULTIPLIER}
              textColor="#fff"
              // Cinematic context — over the dark hero, theme.colors.outline (light gray)
              // washes out. Per ADR-0004's "Welcome stays cinematic" exception, foreground
              // colors on this screen are hardcoded to read against the dark scrim.
              style={[styles.outlinedButton, { borderColor: 'rgba(255,255,255,0.4)' }]}
            >
              Sign In
            </Button>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#000',
  },
  safeArea: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topSection: {
    alignItems: 'center',
    paddingTop: 24,
  },
  logo: {
    width: '80%' as any,
    aspectRatio: 180 / 56,
  },
  bottomSection: {
    padding: 24,
    gap: 12,
  },
  headline: {
    color: '#fff',
    fontWeight: '700',
  },
  subtitle: {
    color: 'rgba(255,255,255,0.8)',
    marginBottom: 8,
  },
  ctaGroup: {
    gap: 12,
  },
  buttonContent: {
    minHeight: AUTH_BUTTON_MIN_HEIGHT,
  },
  buttonLabel: {
    fontSize: 16,
    fontWeight: '600',
    marginHorizontal: 8,
  },
  outlinedButton: {},
});
