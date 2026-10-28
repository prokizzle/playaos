import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

import { getUserErrorMessage } from '@/lib/user-error';

interface QueryErrorStateProps {
  /** The error from a React Query `useQuery`. */
  error: unknown;
  /** Sentry context tag, e.g. 'documents-list'. */
  context: string;
  /** Shown when the raw message is not safe to display. */
  fallback: string;
  onRetry?: () => void;
  retryLabel?: string;
}

/**
 * Standard error state for a failed query.
 *
 * Screens must not render `error.message` directly — server text can contain
 * internal detail (see `lib/server-message.ts`). This runs the error through
 * `getUserErrorMessage`, which sanitizes for display and reports the raw error
 * to Sentry.
 *
 * The `useMemo` is load-bearing: `getUserErrorMessage` calls
 * `logger.captureException` as a side effect, so calling it unmemoized in a
 * render body would report the same error again on every re-render.
 */
export function QueryErrorState({
  error,
  context,
  fallback,
  onRetry,
  retryLabel = 'Retry',
}: QueryErrorStateProps) {
  const theme = useTheme();
  const message = useMemo(
    () => getUserErrorMessage(error, context, fallback),
    [error, context, fallback],
  );

  return (
    <View style={styles.center}>
      <Text variant="bodyMedium" style={[styles.message, { color: theme.colors.error }]}>
        {message}
      </Text>
      {onRetry ? (
        <Button mode="outlined" onPress={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  message: {
    marginBottom: 12,
    textAlign: 'center',
  },
});
