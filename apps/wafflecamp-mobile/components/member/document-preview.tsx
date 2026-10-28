import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { WebView } from 'react-native-webview';
import { useGetDocumentDownloadUrl } from '@/hooks/use-documents';
import { openUrl } from '@/lib/browser';
import { isDocumentBrowserUrl, sanitizeDocumentHtml } from '@/lib/document-html';
import { logger } from '@/lib/logger';
import type { Document } from '@/types/documents';

interface DocumentPreviewProps {
  document: Document;
}

function isExternalUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

export function DocumentPreview({ document }: DocumentPreviewProps) {
  const theme = useTheme();
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const getDownloadUrl = useGetDocumentDownloadUrl();
  const fetchGeneration = useRef(0);

  useEffect(() => {
    setSignedUrl(null);
    const fp = document.filePath;
    if (!fp || isExternalUrl(fp)) return;

    const gen = ++fetchGeneration.current;
    getDownloadUrl.mutate(fp, {
      onSuccess: (result) => {
        if (gen !== fetchGeneration.current) return;
        if (result.url) {
          setSignedUrl(result.url);
        }
      },
    });
  }, [document.filePath, getDownloadUrl.mutate]);

  if (isExternalUrl(document.externalUrl)) {
    const url = document.externalUrl as string;
    return (
      <View
        style={[
          styles.container,
          styles.placeholder,
          { backgroundColor: theme.colors.surfaceVariant },
        ]}
      >
        <Text style={[styles.placeholderText, { color: theme.colors.onSurfaceVariant }]}>
          This document is hosted on the web. Open it to read before you sign.
        </Text>
        <Button mode="contained" onPress={() => void openUrl(url)} style={styles.externalOpen}>
          Open in browser
        </Button>
      </View>
    );
  }

  if (document.htmlContent) {
    const htmlContent = sanitizeDocumentHtml(document.htmlContent);
    const htmlWithStyles = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'">
          <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=yes">
          <style>
            * { box-sizing: border-box; }
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
              font-size: 16px;
              line-height: 1.6;
              padding: 16px;
              margin: 0;
              color: ${theme.colors.onSurface};
              background-color: ${theme.colors.surface};
            }
            h1, h2, h3 { color: ${theme.colors.onSurface}; }
            h1 { font-size: 24px; margin-bottom: 16px; }
            h2 { font-size: 20px; margin-top: 24px; margin-bottom: 12px; }
            h3 { font-size: 18px; margin-top: 20px; margin-bottom: 8px; }
            p { margin-bottom: 12px; }
            ul, ol { padding-left: 24px; margin-bottom: 12px; }
            li { margin-bottom: 4px; }
            table { border-collapse: collapse; width: 100%; margin-bottom: 16px; }
            th, td { border: 1px solid ${theme.colors.outlineVariant}; padding: 8px; text-align: left; }
            th { background-color: ${theme.colors.surfaceVariant}; }
            blockquote { border-left: 4px solid ${theme.colors.outlineVariant}; padding-left: 16px; margin-left: 0; color: ${theme.colors.onSurfaceVariant}; }
            .signature-section {
              margin-top: 32px;
              padding: 16px;
              border: 1px dashed ${theme.colors.outline};
              border-radius: 8px;
              background-color: ${theme.colors.surfaceVariant};
            }
            a { color: ${theme.colors.primary}; }
          </style>
        </head>
        <body>
          ${htmlContent}
        </body>
      </html>
    `;

    return (
      <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
        <WebView
          originWhitelist={['*']}
          source={{ html: htmlWithStyles }}
          style={styles.webview}
          scrollEnabled={true}
          showsVerticalScrollIndicator={true}
          containerStyle={styles.webviewContainer}
          javaScriptEnabled={false}
          domStorageEnabled={false}
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(request) => {
            const { url } = request;
            if (url === 'about:blank') return true;
            // A wildcard origin whitelist routes every scheme through this gate
            // instead of letting WebView launch unlisted schemes automatically.
            if (request.isTopFrame && isDocumentBrowserUrl(url)) {
              void openUrl(url).catch((error: unknown) => {
                logger.captureException(error, { context: 'document-preview-link' });
              });
            }
            return false;
          }}
        />
      </View>
    );
  }

  const needsFilePreview = document.filePath && !isExternalUrl(document.filePath);

  if (needsFilePreview && getDownloadUrl.isError) {
    return (
      <View
        style={[
          styles.container,
          styles.placeholder,
          { backgroundColor: theme.colors.surfaceVariant },
        ]}
      >
        <Text style={[styles.placeholderText, { color: theme.colors.error }]}>
          Could not load this document preview. Try again later.
        </Text>
      </View>
    );
  }

  if (needsFilePreview && !signedUrl && getDownloadUrl.isPending) {
    return (
      <View
        style={[
          styles.container,
          styles.placeholder,
          { backgroundColor: theme.colors.surfaceVariant },
        ]}
      >
        <ActivityIndicator size="large" />
        <Text style={[styles.loadingText, { color: theme.colors.onSurfaceVariant }]}>
          Loading document…
        </Text>
      </View>
    );
  }

  if (signedUrl) {
    return (
      <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
        <WebView
          source={{ uri: signedUrl }}
          javaScriptEnabled={false}
          domStorageEnabled={false}
          allowFileAccess={false}
          allowFileAccessFromFileURLs={false}
          allowUniversalAccessFromFileURLs={false}
          mixedContentMode="never"
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={(request) => request.url === signedUrl}
          style={styles.webview}
          startInLoadingState
          renderLoading={() => (
            <View style={[styles.loading, { backgroundColor: theme.colors.surfaceVariant }]}>
              <ActivityIndicator size="large" />
            </View>
          )}
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        styles.placeholder,
        { backgroundColor: theme.colors.surfaceVariant },
      ]}
    >
      <Text style={[styles.placeholderText, { color: theme.colors.onSurfaceVariant }]}>
        No preview available for this document type.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 8,
    overflow: 'hidden',
    flex: 1,
  },
  webview: {
    flex: 1,
  },
  webviewContainer: {
    flex: 1,
  },
  placeholder: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  placeholderText: {
    textAlign: 'center',
    fontSize: 14,
  },
  externalOpen: {
    marginTop: 16,
  },
  loading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
  },
});
