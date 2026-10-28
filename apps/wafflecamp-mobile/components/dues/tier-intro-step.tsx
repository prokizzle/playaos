import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { useStyles } from '@/hooks/use-styles';
import type { ThemeColors } from '@/hooks/use-theme-colors';
import { R, S } from '@/lib/theme';

export function TierIntroStep() {
  const styles = useStyles(createStyles);

  return (
    <View style={styles.stepContent}>
      <Image
        source={require('@/assets/images/camp/acid-cat-5.png')}
        style={styles.tierIntroImage}
        contentFit="cover"
      />
      <Text style={styles.tierIntroTitle}>Step 1: What tier is right for you?</Text>
      <Text style={styles.bodyText}>
        Please honestly reflect on how you adventure in the default world. What kind of travel
        and/or accommodations do you usually utilize?
      </Text>
      <Text style={styles.bodyText}>
        Do you fall somewhere between tiers? We accept donations to help you bump up closer to what
        you can actually afford to offer.
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    stepContent: {
      gap: S.md,
    },
    bodyText: {
      fontSize: 15,
      lineHeight: 20,
      color: colors.textSecondary,
    },
    tierIntroImage: {
      width: '100%',
      aspectRatio: 4 / 3,
      borderRadius: R.md,
    },
    tierIntroTitle: {
      fontSize: 22,
      lineHeight: 28,
      fontWeight: '600',
      textAlign: 'center',
      color: colors.text,
    },
  });
