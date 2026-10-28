import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { openUrl } from '@/lib/browser';
import { logger } from '@/lib/logger';
import { URLS } from '@/lib/urls';

interface MobileMaintenanceGateProps {
  enabled: boolean;
  updateReady: boolean;
  onUpdate: () => Promise<void>;
  children: ReactNode;
}

export function MobileMaintenanceGate({
  enabled,
  updateReady,
  onUpdate,
  children,
}: MobileMaintenanceGateProps) {
  const theme = useTheme();
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  if (!enabled) return children;

  const run = async (action: () => Promise<unknown>, context: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (error) {
      logger.captureException(error, { context });
      setError('That did not work. Please try again.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
    >
      <Text variant="headlineMedium">A little off-season waffle work</Text>
      <Text variant="bodyLarge">
        We’re upgrading the camp systems. The mobile app is temporarily paused.
      </Text>
      <Text variant="bodyMedium">Your saved offline edits stay on this device.</Text>
      <Button
        mode="contained"
        disabled={busy}
        onPress={() => void run(() => openUrl(URLS.adminBase), 'maintenance-website')}
      >
        Open the camp website
      </Button>
      {updateReady && (
        <Button
          mode="outlined"
          disabled={busy}
          loading={busy}
          onPress={() => void run(onUpdate, 'maintenance-update')}
        >
          Install available update
        </Button>
      )}
      {error && (
        <Text accessibilityRole="alert" style={{ color: theme.colors.error }}>
          {error}
        </Text>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 20 },
});
