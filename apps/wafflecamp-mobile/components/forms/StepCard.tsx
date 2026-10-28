import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, Icon, Text, useTheme } from 'react-native-paper';

export interface StepCardProps {
  icon: string;
  title: string;
  subtitle?: string;
  footer?: ReactNode;
  children: ReactNode;
}

export default function StepCard({ icon, title, subtitle, footer, children }: StepCardProps) {
  const theme = useTheme();
  return (
    <Card>
      <Card.Content>
        <View style={styles.header}>
          <View style={[styles.iconChip, { backgroundColor: theme.colors.primaryContainer }]}>
            <Icon source={icon} size={20} color={theme.colors.onPrimaryContainer} />
          </View>
          <View style={styles.headerText}>
            <Text
              variant="titleMedium"
              style={{ color: theme.colors.onSurface, fontWeight: '600' }}
            >
              {title}
            </Text>
            {subtitle && (
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                {subtitle}
              </Text>
            )}
          </View>
        </View>
        <View style={styles.body}>{children}</View>
        {footer && <View style={styles.footer}>{footer}</View>}
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  iconChip: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1 },
  body: { gap: 12 },
  footer: { marginTop: 12 },
});
