import { Children, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import type { CampThemeColors } from '@/lib/theme/colors';

export type NoticeVariant = 'info' | 'success' | 'warn' | 'danger';

export interface NoticeCardProps {
  variant: NoticeVariant;
  title?: string;
  children: ReactNode;
}

const VARIANT_TO_TOKEN: Record<
  NoticeVariant,
  { bg: keyof CampThemeColors; fg: keyof CampThemeColors }
> = {
  info: { bg: 'tertiaryContainer', fg: 'onTertiaryContainer' },
  success: { bg: 'successContainer', fg: 'onSuccessContainer' },
  warn: { bg: 'primaryContainer', fg: 'onPrimaryContainer' },
  danger: { bg: 'dangerContainer', fg: 'onDangerContainer' },
};

function renderChildren(children: ReactNode, color: string): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child === 'string' || typeof child === 'number') {
      return (
        <Text variant="bodyMedium" style={{ color }}>
          {child}
        </Text>
      );
    }
    return child;
  });
}

export default function NoticeCard({ variant, title, children }: NoticeCardProps) {
  const theme = useTheme();
  const colors = theme.colors as unknown as CampThemeColors;
  const tokens = VARIANT_TO_TOKEN[variant];
  const bg = colors[tokens.bg] as string;
  const fg = colors[tokens.fg] as string;
  return (
    <View style={[styles.root, { backgroundColor: bg }]}>
      {title && (
        <Text variant="titleSmall" style={{ color: fg, marginBottom: 4 }}>
          {title}
        </Text>
      )}
      <View>{renderChildren(children, fg)}</View>
    </View>
  );
}

const styles = StyleSheet.create({ root: { borderRadius: 12, padding: 12 } });
