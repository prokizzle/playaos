import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SignDocumentModal } from '@/components/member/sign-document-modal';
import { signRequest, useSignDocument } from '@/hooks/use-documents';
import { useProfile } from '@/hooks/use-profile';
import { signOut } from '@/hooks/use-sign-out';
import { logger } from '@/lib/logger';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';
import type { Document } from '@/types/documents';

interface DocumentSigningGateProps {
  unsignedDocs: Document[];
}

export function DocumentSigningGate({ unsignedDocs }: DocumentSigningGateProps) {
  const theme = useTheme();
  const signDocument = useSignDocument();
  const { data: profile } = useProfile();
  const [signingDocument, setSigningDocument] = useState<Document | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err: unknown) {
      logger.captureException(err, { context: 'document-gate-sign-out' });
    } finally {
      setIsSigningOut(false);
    }
  }

  const remainingDocs = unsignedDocs;
  const totalRequired = remainingDocs.length;
  const defaultLegalName =
    profile?.firstName && profile?.lastName
      ? `${profile.firstName} ${profile.lastName}`
      : undefined;

  function handleOpenDocuments() {
    setSigningDocument(remainingDocs[0] ?? null);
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
      logger.captureException(e, { context: 'document-gate-sign', documentId });
      useToastStore
        .getState()
        .showToast('error', getUserErrorMessage(e, 'document-sign', 'Failed to sign document.'));
      throw e;
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <Image
            source={require('@/assets/images/camp/laser-cat.png')}
            style={{ width: 180, height: 220, marginBottom: 8 }}
            contentFit="contain"
          />
          <Text style={[styles.title, { color: theme.colors.onBackground }]}>
            Sign Required Documents
          </Text>
          <Text style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}>
            {totalRequired === 0
              ? 'All required documents are signed. Finishing setup...'
              : `${totalRequired} document${totalRequired !== 1 ? 's' : ''} remaining. Review and sign before continuing.`}
          </Text>
        </View>

        <View style={styles.docsGap}>
          {remainingDocs.map((doc) => (
            <Pressable
              key={doc.id}
              style={[styles.docCard, { backgroundColor: theme.colors.elevation.level1 }]}
              onPress={() => setSigningDocument(doc)}
              accessibilityRole="button"
              accessibilityLabel={`Review and sign ${doc.title}`}
            >
              <Text style={[styles.docTitle, { color: theme.colors.onBackground }]}>
                {doc.title}
              </Text>
              {doc.description && (
                <Text
                  style={[styles.docDesc, { color: theme.colors.onSurfaceVariant }]}
                  numberOfLines={3}
                >
                  {doc.description}
                </Text>
              )}
            </Pressable>
          ))}
        </View>

        <Button
          mode="contained"
          onPress={handleOpenDocuments}
          style={styles.cta}
          disabled={remainingDocs.length === 0}
        >
          Review & sign next document
        </Button>

        <Button
          mode="text"
          onPress={handleSignOut}
          loading={isSigningOut}
          disabled={isSigningOut}
          textColor={theme.colors.onSurfaceVariant}
          style={styles.signOutBtn}
        >
          Sign out
        </Button>
      </ScrollView>

      <SignDocumentModal
        document={signingDocument}
        visible={!!signingDocument}
        onDismiss={() => setSigningDocument(null)}
        onSign={handleSignSubmit}
        isPending={signDocument.isPending}
        defaultLegalName={defaultLegalName}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  header: {
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 34,
    lineHeight: 41,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 8,
  },
  docsGap: {
    gap: 12,
    marginBottom: 24,
  },
  docCard: {
    borderRadius: 12,
    padding: 16,
  },
  docTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
  },
  docDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  cta: {
    marginTop: 8,
  },
  signOutBtn: {
    marginTop: 16,
  },
});
