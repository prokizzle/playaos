import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { openUrl } from '@/lib/browser';

type WebViewErrorEvent = { nativeEvent: { code: number; description: string } };
type WebViewHttpErrorEvent = {
  nativeEvent: { url: string; statusCode: number; description: string };
};

import { ActivityIndicator, Button, ProgressBar, useTheme } from 'react-native-paper';
import { WebView } from 'react-native-webview';
import { logger } from '@/lib/logger';
import { URLS } from '@/lib/urls';

interface GivebutterWebViewProps {
  widgetId: string;
}

const MIN_HEIGHT = 700;

/** Origins the checkout WebView may load (admin host + Givebutter). Restricts navigation vs 'https://*'. */
const CHECKOUT_ORIGIN_WHITELIST: string[] = [
  new URL(URLS.adminBase).origin,
  ...URLS.givebutterOrigins,
];

function sanitizeWidgetId(id: string): string {
  return id.replace(/[^a-zA-Z0-9]/g, '');
}

function buildCheckoutUrl(widgetId: string): string {
  return URLS.adminCheckout(widgetId);
}

export function GivebutterWebView({ widgetId }: GivebutterWebViewProps) {
  const safeId = sanitizeWidgetId(widgetId);
  const [hasError, setHasError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const [showWaiting, setShowWaiting] = useState(false);
  const waitingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const theme = useTheme();
  const checkoutUrl = buildCheckoutUrl(safeId);

  const openInBrowser = useCallback(async () => {
    try {
      await openUrl(checkoutUrl);
    } catch (e) {
      logger.captureException(e, { context: 'open-checkout-browser', url: checkoutUrl });
    }
  }, [checkoutUrl]);

  const handleError = useCallback(
    (event: WebViewErrorEvent) => {
      logger.warn('WebView load error', {
        url: checkoutUrl,
        code: event.nativeEvent.code,
        description: event.nativeEvent.description,
      });
      setHasError(true);
    },
    [checkoutUrl],
  );

  const handleHttpError = useCallback((event: WebViewHttpErrorEvent) => {
    logger.warn('WebView HTTP error', {
      url: event.nativeEvent.url,
      statusCode: event.nativeEvent.statusCode,
      description: event.nativeEvent.description,
    });
    if (event.nativeEvent.statusCode >= 400) {
      setHasError(true);
    }
  }, []);

  const handleLoadEnd = useCallback(() => {
    setIsLoading(false);
    if (waitingTimerRef.current) {
      clearTimeout(waitingTimerRef.current);
    }
    waitingTimerRef.current = setTimeout(() => {
      setShowWaiting(true);
    }, 30000);
  }, []);

  const handleRetry = useCallback(() => {
    setHasError(false);
    setIsLoading(true);
    setShowWaiting(false);
    if (waitingTimerRef.current) {
      clearTimeout(waitingTimerRef.current);
    }
    setRetryKey((k) => k + 1);
  }, []);

  useEffect(() => {
    return () => {
      if (waitingTimerRef.current) {
        clearTimeout(waitingTimerRef.current);
      }
    };
  }, []);

  if (hasError || Platform.OS === 'web') {
    return (
      <View style={styles.errorContainer}>
        <Text style={[styles.errorText, { color: theme.colors.onSurfaceVariant }]}>
          Unable to load the payment form.
        </Text>
        {Platform.OS !== 'web' && (
          <Button mode="contained" onPress={handleRetry}>
            Try Again
          </Button>
        )}
        <Button mode="outlined" onPress={openInBrowser}>
          Open in Browser
        </Button>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {isLoading && <ProgressBar indeterminate style={styles.progressBar} />}
      <WebView
        key={`${safeId}-${retryKey}`}
        source={{ uri: checkoutUrl }}
        style={styles.webview}
        onError={handleError}
        onHttpError={handleHttpError}
        onLoadEnd={handleLoadEnd}
        javaScriptEnabled
        domStorageEnabled
        originWhitelist={CHECKOUT_ORIGIN_WHITELIST}
      />
      {showWaiting && (
        <View style={styles.waitingContainer}>
          <ActivityIndicator size="small" />
          <Text style={[styles.waitingText, { color: theme.colors.onSurfaceVariant }]}>
            Waiting for payment confirmation...
          </Text>
        </View>
      )}
      <View style={styles.browserLinkWrap}>
        <Button mode="outlined" compact onPress={openInBrowser}>
          Open in Browser
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: MIN_HEIGHT,
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  errorContainer: {
    alignItems: 'center',
    gap: 8,
    padding: 16,
  },
  errorText: {
    fontSize: 15,
    lineHeight: 20,
    textAlign: 'center',
  },
  browserLinkWrap: {
    alignItems: 'center',
    marginTop: 8,
  },
  progressBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  waitingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  waitingText: {
    fontSize: 13,
    marginLeft: 8,
  },
});
