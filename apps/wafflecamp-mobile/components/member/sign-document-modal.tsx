import { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Button, Checkbox, Icon, Modal, Portal, TextInput, useTheme } from 'react-native-paper';
import { useGetDocumentDownloadUrl } from '@/hooks/use-documents';
import { openUrl } from '@/lib/browser';
import { logger } from '@/lib/logger';
import { useToastStore } from '@/stores/toast-store';
import type { Document } from '@/types/documents';
import { DocumentPreview } from './document-preview';
import { SignaturePad, type SignaturePadRef } from './signature-pad';

interface SignDocumentModalProps {
  document: Document | null;
  visible: boolean;
  onDismiss: () => void;
  onSign: (
    documentId: string,
    signatureDataUrl: string,
    legalName: string,
  ) => Promise<{ signatureId: string; signedPdfPath: string | null }>;
  isPending: boolean;
  defaultLegalName?: string;
}

type WizardStep = 'review' | 'sign' | 'success';

function getCurrentDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function canShowPreview(doc: Document): boolean {
  return !!(doc.htmlContent || doc.filePath || doc.externalUrl);
}

export function SignDocumentModal({
  document,
  visible,
  onDismiss,
  onSign,
  isPending,
  defaultLegalName,
}: SignDocumentModalProps) {
  const theme = useTheme();
  const { height: screenHeight } = useWindowDimensions();
  const signaturePadRef = useRef<SignaturePadRef>(null);

  const [legalName, setLegalName] = useState('');
  const [hasSignatureInk, setHasSignatureInk] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [signingDate, setSigningDate] = useState('');
  const [step, setStep] = useState<WizardStep>('review');
  const [signedPdfPath, setSignedPdfPath] = useState<string | null>(null);
  const prevVisibleRef = useRef(false);

  const getDownloadUrl = useGetDocumentDownloadUrl();

  useEffect(() => {
    const justOpened = visible && !prevVisibleRef.current;
    prevVisibleRef.current = visible;

    if (justOpened) {
      setSigningDate(getCurrentDateInputValue());
      setLegalName(defaultLegalName ?? '');
      setHasSignatureInk(false);
      setAgreed(false);
      setStep('review');
      setSignedPdfPath(null);
    } else if (visible && defaultLegalName && !legalName) {
      setLegalName(defaultLegalName);
    }
  }, [visible, defaultLegalName, legalName]);

  const handleSign = async () => {
    if (!document || !legalName.trim() || !agreed || !hasSignatureInk) return;
    try {
      const dataUrl = await signaturePadRef.current?.exportSignature();
      if (!dataUrl) {
        useToastStore.getState().showToast('error', 'Please add your signature.');
        return;
      }
      const result = await onSign(document.id, dataUrl, legalName.trim());
      setSignedPdfPath(result.signedPdfPath);
      setStep('success');
    } catch {
      // Error already logged and toasted by the caller; modal stays on sign step.
    }
  };

  const handleViewSignedPdf = () => {
    if (!signedPdfPath) return;
    getDownloadUrl.mutate(signedPdfPath, {
      onSuccess: (result) => {
        openUrl(result.url).catch((err) => {
          logger.captureException(err, { context: 'open-signed-pdf-url' });
          useToastStore.getState().showToast('error', 'Could not open the document.');
        });
      },
      onError: (err) => {
        logger.captureException(err, { context: 'get-signed-pdf-url', path: signedPdfPath });
        useToastStore.getState().showToast('error', 'Could not load the signed document.');
      },
    });
  };

  const canSign = hasSignatureInk && legalName.trim().length > 0 && agreed;

  if (!document) return null;

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onDismiss}
        contentContainerStyle={[
          styles.container,
          { backgroundColor: theme.colors.surface, height: screenHeight - 120 },
        ]}
      >
        {step === 'success' && (
          <View style={styles.successContainer}>
            <Icon source="check-circle" size={64} color={theme.colors.primary} />
            <Text style={[styles.successTitle, { color: theme.colors.onSurface }]}>
              Document Signed!
            </Text>
            <Text style={[styles.successSubtitle, { color: theme.colors.onSurfaceVariant }]}>
              Signed on {signingDate}
            </Text>
            {signedPdfPath && (
              <Button
                mode="outlined"
                onPress={handleViewSignedPdf}
                loading={getDownloadUrl.isPending}
                disabled={getDownloadUrl.isPending}
                icon="file-download"
                style={styles.successButton}
              >
                View Signed PDF
              </Button>
            )}
            <Button mode="contained" onPress={onDismiss} style={styles.successButton}>
              Done
            </Button>
          </View>
        )}

        {step === 'review' && (
          <View style={styles.flex}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: theme.colors.onSurface }]}>Review document</Text>
              <Text
                style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}
                numberOfLines={2}
              >
                {document.title}
              </Text>
            </View>

            {canShowPreview(document) ? (
              <View style={styles.flex}>
                <DocumentPreview document={document} />
              </View>
            ) : document.url ? (
              <View style={styles.externalNotice}>
                <Icon source="open-in-new" size={24} color={theme.colors.onSurfaceVariant} />
                <Text style={[styles.externalText, { color: theme.colors.onSurfaceVariant }]}>
                  This document is hosted externally.
                </Text>
                <Button
                  mode="outlined"
                  onPress={() => {
                    openUrl(document.url!).catch((err) => {
                      logger.captureException(err, { context: 'open-document-review-url' });
                      useToastStore.getState().showToast('error', 'Could not open the document.');
                    });
                  }}
                  style={styles.externalButton}
                >
                  Open in browser
                </Button>
              </View>
            ) : (
              <View style={styles.externalNotice}>
                <Icon
                  source="file-document-outline"
                  size={24}
                  color={theme.colors.onSurfaceVariant}
                />
                <Text style={[styles.externalText, { color: theme.colors.onSurfaceVariant }]}>
                  No preview available. Please contact camp leadership if you need a copy to review.
                </Text>
              </View>
            )}

            <View style={[styles.footer, { borderTopColor: theme.colors.outlineVariant }]}>
              <View style={styles.buttonRow}>
                <Button mode="outlined" onPress={onDismiss} style={styles.button}>
                  Cancel
                </Button>
                <Button
                  mode="contained"
                  onPress={() => setStep('sign')}
                  icon="draw"
                  style={styles.button}
                >
                  Proceed to sign
                </Button>
              </View>
            </View>
          </View>
        )}

        {step === 'sign' && (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.flex}
          >
            <View style={styles.flex}>
              <View style={styles.header}>
                <Text style={[styles.title, { color: theme.colors.onSurface }]}>Sign document</Text>
                <Text
                  style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}
                  numberOfLines={1}
                >
                  {document.title}
                </Text>
              </View>

              <View style={styles.nameAndDateRow}>
                <TextInput
                  mode="outlined"
                  label="Legal Name"
                  placeholder="Your full legal name"
                  value={legalName}
                  onChangeText={setLegalName}
                  autoComplete="name"
                  autoCapitalize="words"
                  style={styles.nameField}
                />
                <TextInput
                  mode="outlined"
                  label="Date"
                  value={signingDate}
                  editable={false}
                  style={styles.dateField}
                />
              </View>

              <View style={styles.signatureField}>
                <Text style={[styles.fieldLabel, { color: theme.colors.onSurface }]}>
                  Signature
                </Text>
                <SignaturePad
                  ref={signaturePadRef}
                  onSignatureChange={(url) => {
                    if (!url) setHasSignatureInk(false);
                  }}
                  onDrawingStart={() => setHasSignatureInk(true)}
                  height={180}
                />
              </View>
            </View>

            <View style={[styles.footer, { borderTopColor: theme.colors.outlineVariant }]}>
              <View
                style={[
                  styles.agreementContainer,
                  { borderColor: agreed ? theme.colors.primary : theme.colors.outline },
                ]}
              >
                <Checkbox.Item
                  label="I have read and agree to the terms of this document. I understand that my electronic signature is legally binding."
                  status={agreed ? 'checked' : 'unchecked'}
                  onPress={() => setAgreed(!agreed)}
                  mode="android"
                  position="leading"
                  style={styles.checkboxItem}
                  labelStyle={styles.checkboxLabel}
                />
              </View>

              <View style={styles.buttonRow}>
                <Button
                  mode="outlined"
                  onPress={() => setStep('review')}
                  disabled={isPending}
                  icon="arrow-left"
                  style={styles.button}
                >
                  Back
                </Button>
                <Button
                  mode="contained"
                  onPress={handleSign}
                  disabled={!canSign || isPending}
                  loading={isPending}
                  style={styles.button}
                >
                  Sign document
                </Button>
              </View>
            </View>
          </KeyboardAvoidingView>
        )}
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  container: {
    margin: 16,
    padding: 16,
    borderRadius: 16,
  },
  header: {
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
  },
  description: {
    fontSize: 14,
    marginBottom: 16,
  },
  externalNotice: {
    alignItems: 'center',
    paddingVertical: 32,
    gap: 12,
  },
  externalText: {
    fontSize: 14,
    textAlign: 'center',
  },
  externalButton: {
    marginTop: 4,
  },
  nameAndDateRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  nameField: {
    flex: 1,
    minWidth: 150,
  },
  dateField: {
    flexGrow: 0,
    flexShrink: 0,
    width: 168,
  },
  signatureField: {
    flex: 1,
    marginBottom: 8,
  },
  fieldLabel: {
    fontSize: 12,
    marginBottom: 8,
    fontWeight: '500',
  },
  agreementContainer: {
    marginBottom: 12,
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  checkboxItem: {
    paddingVertical: 8,
    paddingRight: 12,
  },
  checkboxLabel: {
    fontSize: 13,
    lineHeight: 18,
  },
  flex: {
    flex: 1,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  button: {
    flex: 1,
  },
  successContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
    gap: 12,
  },
  successTitle: {
    fontSize: 22,
    fontWeight: '600',
    marginTop: 8,
  },
  successSubtitle: {
    fontSize: 14,
  },
  successButton: {
    marginTop: 4,
    alignSelf: 'stretch',
  },
});
