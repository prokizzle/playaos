import type { PropsWithChildren, ReactElement, ReactNode } from 'react';
import { ScrollView, type ScrollViewProps, StyleSheet, View } from 'react-native';
import { type MD3Theme, Text, useTheme } from 'react-native-paper';
import { eyebrowText, sectionTitleText, stampedShadow } from '@/lib/design-tokens';
import { fontFamily } from '@/lib/paper-fonts';
import { memberShellBackground } from './scenes/shell-background';

interface DetailScrollProps extends PropsWithChildren {
  header?: ReactNode;
  footer?: ReactNode;
  refreshControl?: ScrollViewProps['refreshControl'];
}

interface DetailHeaderProps {
  title: string;
  eyebrow?: string;
  subtitle?: string;
  meta?: ReactNode;
}

interface DetailCardProps extends PropsWithChildren {
  title?: string;
  subtitle?: string;
  accent?: boolean;
}

export function DetailScreenScroll({
  children,
  header,
  footer,
  refreshControl,
}: DetailScrollProps): ReactElement {
  const theme = useTheme();
  const shellBg = memberShellBackground(theme);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: shellBg }}
      contentContainerStyle={styles.scrollContent}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={refreshControl}
    >
      {header}
      {children}
      {footer}
    </ScrollView>
  );
}

export function DetailHeader({ title, eyebrow, subtitle, meta }: DetailHeaderProps): ReactElement {
  const theme = useTheme();

  return (
    <View style={styles.header}>
      {eyebrow ? (
        <Text style={[eyebrowText, styles.eyebrow, { color: theme.colors.onSurfaceVariant }]}>
          {eyebrow}
        </Text>
      ) : null}
      <Text style={[styles.title, { color: theme.colors.onSurface }]}>{title}</Text>
      {subtitle ? (
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, marginTop: 6 }}>
          {subtitle}
        </Text>
      ) : null}
      {meta ? <View style={styles.meta}>{meta}</View> : null}
    </View>
  );
}

export function DetailCard({
  title,
  subtitle,
  accent = false,
  children,
}: DetailCardProps): ReactElement {
  const theme = useTheme();
  const colors = getDetailCardColors(theme, accent);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.background,
          borderColor: colors.border,
        },
        !theme.dark && stampedShadow({ offset: accent ? 3 : 2 }),
      ]}
    >
      {title ? (
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.title }]}>{title}</Text>
          {subtitle ? (
            <Text variant="bodySmall" style={{ color: colors.subtitle, marginTop: 3 }}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function DetailSectionLabel({ children }: PropsWithChildren): ReactElement {
  const theme = useTheme();

  return (
    <Text style={[sectionTitleText, styles.sectionLabel, { color: theme.colors.onSurfaceVariant }]}>
      {children}
    </Text>
  );
}

function getDetailCardColors(theme: MD3Theme, accent: boolean) {
  return {
    background: accent ? theme.colors.primaryContainer : theme.colors.surface,
    border: accent ? theme.colors.outline : theme.colors.outlineVariant,
    title: accent ? theme.colors.onPrimaryContainer : theme.colors.onSurface,
    subtitle: accent ? theme.colors.onPrimaryContainer : theme.colors.onSurfaceVariant,
  };
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 44,
    gap: 14,
  },
  header: {
    paddingTop: 4,
    paddingBottom: 2,
  },
  eyebrow: {
    marginBottom: 6,
  },
  title: {
    fontFamily: fontFamily.display.bold,
    fontSize: 32,
    lineHeight: 35,
    letterSpacing: -0.5,
  },
  meta: {
    marginTop: 10,
  },
  card: {
    borderWidth: 2,
    borderRadius: 18,
    padding: 16,
  },
  cardHeader: {
    marginBottom: 12,
  },
  cardTitle: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
  },
  sectionLabel: {
    marginTop: 6,
    marginBottom: -2,
  },
});
