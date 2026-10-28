import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { logger } from '@/lib/logger';

interface Props {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage?: string;
}

interface DefaultErrorFallbackProps {
  message?: string;
  onReset: () => void;
}

function DefaultErrorFallback({ message, onReset }: DefaultErrorFallbackProps) {
  const theme = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Text variant="titleLarge" style={[styles.title, { color: theme.colors.onSurface }]}>
        Something went wrong
      </Text>
      <Text
        variant="bodyMedium"
        style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}
      >
        Please try again
      </Text>
      {__DEV__ && message && (
        <Text style={[styles.devError, { color: theme.colors.error }]}>{message}</Text>
      )}
      <Button mode="outlined" style={styles.button} onPress={onReset}>
        Try Again
      </Button>
    </View>
  );
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error?.message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Structured logging via our centralized logger/Sentry wrapper
    logger.captureException(error, {
      component: 'ErrorBoundary',
      componentStack: info.componentStack ?? undefined,
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        this.props.fallback ?? (
          <DefaultErrorFallback
            message={this.state.errorMessage}
            onReset={() => this.setState({ hasError: false, errorMessage: undefined })}
          />
        )
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    textAlign: 'center',
    fontWeight: '600',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: 8,
  },
  button: {
    marginTop: 16,
  },
  devError: {
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
    marginTop: 8,
    fontFamily: 'monospace',
  },
});
