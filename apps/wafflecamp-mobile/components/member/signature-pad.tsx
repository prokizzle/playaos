import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import SignatureScreen, { type SignatureViewRef } from 'react-native-signature-canvas';

export interface SignaturePadRef {
  clear: () => void;
  isEmpty: () => boolean;
  /** Reads the current canvas into a data URL (invokes `onSignatureChange` when not using this promise). */
  exportSignature: () => Promise<string | null>;
}

interface SignaturePadProps {
  onSignatureChange: (dataUrl: string | null) => void;
  onDrawingStart?: () => void;
  width?: number;
  height?: number;
  backgroundColor?: string;
  penColor?: string;
}

export const SignaturePad = forwardRef<SignaturePadRef, SignaturePadProps>(
  (
    {
      onSignatureChange,
      onDrawingStart,
      width,
      height = 150,
      backgroundColor = '#ffffff',
      penColor = '#000000',
    },
    ref,
  ) => {
    const theme = useTheme();
    const signatureRef = useRef<SignatureViewRef>(null);
    const pendingExportRef = useRef<((value: string | null) => void) | null>(null);
    const [isEmpty, setIsEmpty] = useState(true);

    const handleOK = useCallback(
      (signature: string) => {
        setIsEmpty(false);
        onSignatureChange(signature);
        pendingExportRef.current?.(signature);
        pendingExportRef.current = null;
      },
      [onSignatureChange],
    );

    const handleEmpty = useCallback(() => {
      setIsEmpty(true);
      onSignatureChange(null);
      pendingExportRef.current?.(null);
      pendingExportRef.current = null;
    }, [onSignatureChange]);

    const handleClear = useCallback(() => {
      signatureRef.current?.clearSignature();
      setIsEmpty(true);
      onSignatureChange(null);
    }, [onSignatureChange]);

    const handleBegin = useCallback(() => {
      if (isEmpty) {
        setIsEmpty(false);
      }
      onDrawingStart?.();
    }, [isEmpty, onDrawingStart]);

    useImperativeHandle(
      ref,
      () => ({
        clear: () => {
          signatureRef.current?.clearSignature();
          setIsEmpty(true);
          onSignatureChange(null);
        },
        isEmpty: () => isEmpty,
        exportSignature: () =>
          new Promise<string | null>((resolve) => {
            pendingExportRef.current = resolve;
            signatureRef.current?.readSignature();
          }),
      }),
      [isEmpty, onSignatureChange],
    );

    return (
      <View style={[styles.container, width != null && { width }]}>
        <View
          style={[
            styles.canvasContainer,
            {
              height,
              backgroundColor,
              borderColor: theme.colors.outline,
              ...(width != null ? { width } : {}),
            },
          ]}
        >
          <SignatureScreen
            ref={signatureRef}
            onOK={handleOK}
            onEmpty={handleEmpty}
            onBegin={handleBegin}
            webStyle={`
              .m-signature-pad--footer { display: none !important; }
              .m-signature-pad {
                box-shadow: none;
                border: none;
              }
              .m-signature-pad--body {
                border: none;
              }
            `}
            backgroundColor={backgroundColor}
            penColor={penColor}
            dataURL=""
            autoClear={false}
            descriptionText=""
          />
        </View>
        <View style={styles.footer}>
          <Text style={[styles.hint, { color: theme.colors.onSurfaceVariant }]}>
            Draw your signature above
          </Text>
          <Button mode="text" compact onPress={handleClear} disabled={isEmpty}>
            Clear
          </Button>
        </View>
      </View>
    );
  },
);

SignaturePad.displayName = 'SignaturePad';

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  canvasContainer: {
    borderWidth: 1,
    borderRadius: 8,
    overflow: 'hidden',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  hint: {
    fontSize: 12,
  },
});
