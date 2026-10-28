import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { ApiError } from '@/lib/api';
import { logger } from '@/lib/logger';
import { URLS } from '@/lib/urls';

export function PayDuesUnavailable({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const theme = useTheme();
  const [failed, setFailed] = useState(false);
  const handoff =
    error instanceof ApiError &&
    (error.status === 410 || error.status === 426) &&
    error.code === 'LEGACY_MOBILE_HOST_REQUIRED';
  const open = async () => {
    try {
      setFailed(false);
      await Linking.openURL(URLS.memberPayDues);
    } catch (error) {
      logger.captureException(error, { context: 'pay-dues-website' });
      setFailed(true);
    }
  };
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Text variant="titleLarge">
        {handoff ? 'Pay dues on the camp website' : 'Dues information is unavailable'}
      </Text>
      <Text>
        {handoff
          ? 'Continue on the camp website and sign in there to review your dues and pay.'
          : 'We could not load your dues information. Try again before making a payment.'}
      </Text>
      {handoff && (
        <Button mode="contained" onPress={() => void open()}>
          Open camp website
        </Button>
      )}
      {failed && (
        <Text accessibilityRole="alert">Could not open the website. Please try again.</Text>
      )}
      <Button onPress={onRetry}>Try again</Button>
    </View>
  );
}
const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
});
