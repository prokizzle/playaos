import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  SegmentedButtons,
  Text,
  useTheme,
} from 'react-native-paper';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { DocumentRow } from '@/components/member/document-row';
import { SignDocumentModal } from '@/components/member/sign-document-modal';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { signRequest, useDocuments, useSignDocument } from '@/hooks/use-documents';
import { useProfile } from '@/hooks/use-profile';
import { logger } from '@/lib/logger';
import type { CampThemeColors } from '@/lib/theme/colors';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';
import { type Document, requiresSignature } from '@/types/documents';

type DocTab = 'to_sign' | 'signed' | 'resources';

export default function DocumentsScreen() {
  const theme = useTheme();
  const colors = theme.colors as unknown as CampThemeColors;
  const [tab, setTab] = useState<DocTab>('resources');
  const [signingDocument, setSigningDocument] = useState<Document | null>(null);
  const { data, isLoading, error, refetch, isRefetching, dataUpdatedAt } = useDocuments();
  const signDocument = useSignDocument();
  const { data: profile } = useProfile();

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (error) {
    return (
      <QueryErrorState
        error={error}
        context="documents-list"
        fallback="We couldn’t load your documents. Please try again."
        onRetry={() => refetch()}
      />
    );
  }

  const documents = data?.documents ?? [];
  const toSign = documents.filter((d) => d.status === 'pending' && requiresSignature(d.type));
  const signed = documents.filter((d) => d.status === 'signed');
  const resources = documents.filter((d) => !requiresSignature(d.type));

  const tabDocs = tab === 'to_sign' ? toSign : tab === 'signed' ? signed : resources;

  function handleSign(doc: Document) {
    setSigningDocument(doc);
  }

  async function handleSignSubmit(
    documentId: string,
    signatureDataUrl: string,
    legalName: string,
  ): Promise<{ signatureId: string; signedPdfPath: string | null }> {
    try {
      // Sign in the scope of the document the member opened, not the list's latest refetch.
      const opened = signingDocument?.id === documentId ? signingDocument : { id: documentId };
      const result = await signDocument.mutateAsync(
        signRequest(opened, signatureDataUrl, legalName),
      );
      return { signatureId: result.signatureId, signedPdfPath: result.signedPdfPath ?? null };
    } catch (e: unknown) {
      logger.captureException(e, { context: 'document-sign', documentId });
      useToastStore
        .getState()
        .showToast('error', getUserErrorMessage(e, 'document-sign', 'Failed to sign document.'));
      throw e;
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      {/* Tab Switcher */}
      <View style={styles.tabBar}>
        <SegmentedButtons
          value={tab}
          onValueChange={(value) => setTab(value as DocTab)}
          buttons={[
            { value: 'resources', label: 'Resources' },
            { value: 'to_sign', label: `To Sign (${toSign.length})` },
            { value: 'signed', label: 'Signed' },
          ]}
        />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
      >
        <LastUpdatedLabel updatedAt={dataUpdatedAt} />
        {toSign.length > 0 && tab !== 'to_sign' && (
          <Card
            mode="outlined"
            style={[
              styles.mbLg,
              { backgroundColor: colors.surfaceWarm, borderColor: colors.outlineVariant },
            ]}
          >
            <Card.Content>
              <Text variant="bodyMedium" style={{ fontWeight: '500' }}>
                {toSign.length === 1
                  ? '1 document needs your signature.'
                  : `${toSign.length} documents need your signature.`}
              </Text>
              <Text
                variant="bodySmall"
                style={[styles.mtXxs, { color: theme.colors.onSurfaceVariant }]}
              >
                Review and sign them before you disappear into the dust.
              </Text>
              <Button
                mode="contained"
                compact
                style={[styles.mtSm, styles.selfStart]}
                onPress={() => setTab('to_sign')}
              >
                Review & sign
              </Button>
            </Card.Content>
          </Card>
        )}

        {tabDocs.length === 0 ? (
          <View style={styles.emptyState}>
            <Text variant="titleMedium" style={{ textAlign: 'center' }}>
              {tab === 'to_sign'
                ? 'All caught up!'
                : tab === 'signed'
                  ? 'No signed documents yet'
                  : 'No camp docs yet'}
            </Text>
            <Text
              variant="bodyMedium"
              style={[styles.mtSm, { color: theme.colors.onSurfaceVariant, textAlign: 'center' }]}
            >
              {tab === 'to_sign'
                ? 'No documents need your signature right now. Hit the playa.'
                : tab === 'signed'
                  ? "Once you sign something, we'll stash it here for safekeeping."
                  : 'Camp info and policies will appear here when they are ready.'}
            </Text>
          </View>
        ) : (
          tabDocs.map((doc) => (
            <DocumentRow
              key={doc.id}
              doc={doc}
              onSign={tab === 'to_sign' ? () => handleSign(doc) : undefined}
            />
          ))
        )}
      </ScrollView>

      <SignDocumentModal
        document={signingDocument}
        visible={!!signingDocument}
        onDismiss={() => setSigningDocument(null)}
        onSign={handleSignSubmit}
        isPending={signDocument.isPending}
        defaultLegalName={
          profile?.firstName && profile?.lastName
            ? `${profile.firstName} ${profile.lastName}`
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  tabBar: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  scrollContent: {
    padding: 16,
  },
  emptyState: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  mbLg: {
    marginBottom: 16,
  },
  mtXxs: {
    marginTop: 2,
  },
  mtSm: {
    marginTop: 8,
  },
});
