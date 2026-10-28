import { Image } from 'expo-image';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useStyles } from '@/hooks/use-styles';
import type { ThemeColors } from '@/hooks/use-theme-colors';
import { S } from '@/lib/theme';

const DirectoryHeader = memo(function DirectoryHeader() {
  const styles = useStyles(createStyles);
  return (
    <View style={styles.header}>
      <Image
        source={require('@/assets/images/camp/cat-camp-2.jpg')}
        style={{ width: 160, height: 80 }}
        contentFit="contain"
      />
      <Text style={[styles.labelSm, styles.mtXxs]}>Your Camp Crew</Text>
    </View>
  );
});

export { DirectoryHeader };
export default DirectoryHeader;

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    header: {
      alignItems: 'center',
      paddingTop: S.md,
    },
    labelSm: {
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '500',
      color: colors.textTertiary,
    },
    mtXxs: {
      marginTop: 2,
    },
  });
