import { StyleSheet, Text, View } from 'react-native';
import { Button, Card, useTheme } from 'react-native-paper';
import { useGetDocumentDownloadUrl } from '@/hooks/use-documents';
import { openUrl } from '@/lib/browser';
import { logger } from '@/lib/logger';
import { formatFriendlyDate } from '@/lib/utils';
import { useToastStore } from '@/stores/toast-store';
import { type Document, requiresSignature } from '@/types/documents';

export function DocumentRow({ doc, onSign }: { doc: Document; onSign?: (doc: Document) => void }) {
  const theme = useTheme();
  const getDownloadUrl = useGetDocumentDownloadUrl();
  const isSignatureDoc = requiresSignature(doc.type);

  const externalLink = doc.externalUrl ?? doc.url ?? null;
  const canViewSigned = doc.status === 'signed' && !!doc.signedPdfPath;
  const canViewStored = !canViewSigned && !!doc.filePath;
  const canViewExternal = !canViewSigned && !canViewStored && !!externalLink;

  const showOpenError = () =>
    useToastStore.getState().showToast('error', 'Could not open the document.');

  const handleViewSignedCopy = () => {
    if (!doc.signedPdfPath) return;
    getDownloadUrl.mutate(doc.signedPdfPath, {
      onSuccess: (result) => {
        openUrl(result.url).catch((err) => {
          logger.captureException(err, { context: 'open-signed-pdf-url' });
          showOpenError();
        });
      },
      onError: (err) => {
        logger.captureException(err, { context: 'get-signed-pdf-url', path: doc.signedPdfPath });
        useToastStore.getState().showToast('error', 'Could not load the signed document.');
      },
    });
  };

  const handleViewStoredFile = () => {
    if (!doc.filePath) return;
    getDownloadUrl.mutate(doc.filePath, {
      onSuccess: (result) => {
        openUrl(result.url).catch((err) => {
          logger.captureException(err, { context: 'open-document-file-url' });
          showOpenError();
        });
      },
      onError: (err) => {
        logger.captureException(err, { context: 'get-document-file-url', path: doc.filePath });
        useToastStore.getState().showToast('error', 'Could not load the document.');
      },
    });
  };

  const handleViewExternal = () => {
    if (!externalLink) return;
    openUrl(externalLink).catch((err) => {
      logger.captureException(err, { context: 'open-document-url' });
      showOpenError();
    });
  };

  const dueLabel =
    isSignatureDoc && doc.dueDate ? formatFriendlyDate(doc.dueDate, { withYear: true }) : '';
  const signedLabel =
    isSignatureDoc && doc.signedAt ? formatFriendlyDate(doc.signedAt, { withYear: true }) : '';
  const requirementLabel = isSignatureDoc ? (doc.isRequired ? 'Required' : 'Optional') : '';

  return (
    <Card style={styles.mbMd}>
      <Card.Content>
        <View style={styles.rowBetween}>
          <View style={styles.docContent}>
            <Text style={[styles.bodyLg, { color: theme.colors.onBackground }, styles.fontMedium]}>
              {doc.title}
            </Text>
            {doc.description && (
              <Text
                style={[styles.bodySm, { color: theme.colors.onSurfaceVariant }, styles.mtXxs]}
                numberOfLines={3}
              >
                {doc.description}
              </Text>
            )}
            {isSignatureDoc && (
              <View style={styles.mtSm}>
                {dueLabel ? (
                  <Text style={[styles.labelSm, { color: 'rgb(249, 115, 22)' }]}>
                    Due: {dueLabel}
                  </Text>
                ) : null}
                {signedLabel ? (
                  <Text style={[styles.labelSm, { color: 'rgb(34, 197, 94)' }, styles.mtXxs]}>
                    Signed: {signedLabel}
                  </Text>
                ) : null}
                <Text
                  style={[styles.labelSm, { color: theme.colors.onSurfaceVariant }, styles.mtXxs]}
                >
                  {requirementLabel} · {doc.type}
                </Text>
              </View>
            )}
          </View>
          <View style={styles.docActions}>
            {onSign && (
              <Button mode="contained" compact onPress={() => onSign(doc)}>
                Sign
              </Button>
            )}
            {!onSign && canViewSigned && (
              <Button
                mode="outlined"
                compact
                onPress={handleViewSignedCopy}
                loading={getDownloadUrl.isPending}
                disabled={getDownloadUrl.isPending}
                icon="file-document"
              >
                View Signed Copy
              </Button>
            )}
            {!onSign && canViewStored && (
              <Button
                mode="outlined"
                compact
                onPress={handleViewStoredFile}
                loading={getDownloadUrl.isPending}
                disabled={getDownloadUrl.isPending}
                icon="file-document"
              >
                View
              </Button>
            )}
            {!onSign && canViewExternal && (
              <Button mode="outlined" compact onPress={handleViewExternal} icon="open-in-new">
                View
              </Button>
            )}
          </View>
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  docContent: {
    flex: 1,
    marginRight: 12,
  },
  docActions: {
    alignItems: 'flex-end',
    gap: 4,
  },
  bodyLg: {
    fontSize: 17,
    lineHeight: 22,
  },
  bodySm: {
    fontSize: 13,
    lineHeight: 18,
  },
  labelSm: {
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '500',
  },
  fontMedium: {
    fontWeight: '500',
  },
  mbMd: {
    marginBottom: 12,
  },
  mtXxs: {
    marginTop: 2,
  },
  mtSm: {
    marginTop: 8,
  },
});
