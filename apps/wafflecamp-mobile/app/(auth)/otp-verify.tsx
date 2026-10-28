import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';
import FormTextInput from '@/components/forms/FormTextInput';
import { supabase } from '@/lib/supabase';
import { S } from '@/lib/theme';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';

const AUTH_BUTTON_MIN_HEIGHT = 52;
const RESEND_COOLDOWN_SECONDS = 60;

export default function OTPVerifyScreen() {
  const { email } = useLocalSearchParams<{ email: string }>();
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(RESEND_COOLDOWN_SECONDS);
  const cooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const theme = useTheme();
  const showToast = useToastStore((s) => s.showToast);

  function startCooldown() {
    if (cooldownRef.current) clearInterval(cooldownRef.current);
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    cooldownRef.current = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(cooldownRef.current!);
          cooldownRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: startCooldown only uses stable refs/setters and is intentionally run once on mount
  useEffect(() => {
    startCooldown();
    return () => {
      if (cooldownRef.current) clearInterval(cooldownRef.current);
    };
  }, []);

  async function handleVerify() {
    const trimmed = token.trim();
    if (trimmed.length !== 6) {
      showToast('error', 'Enter the 6-digit code');
      return;
    }
    try {
      setLoading(true);
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: email!,
        token: token.trim(),
        type: 'email',
      });
      if (verifyError) throw verifyError;
      router.dismissAll();
    } catch (e: unknown) {
      showToast(
        'error',
        getUserErrorMessage(e, 'otp-verify', 'Verification failed. Please try again.'),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    try {
      setLoading(true);
      const { error: resendError } = await supabase.auth.signInWithOtp({
        email: email!,
      });
      if (resendError) throw resendError;
      startCooldown();
    } catch (e: unknown) {
      showToast(
        'error',
        getUserErrorMessage(e, 'otp-resend', 'Failed to resend code. Please try again.'),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: theme.colors.background }]}
    >
      <Text variant="headlineSmall" style={[styles.heading, { color: theme.colors.onBackground }]}>
        Check Your Email
      </Text>
      <Text
        variant="bodyMedium"
        style={[styles.subtitle, { color: theme.colors.onSurfaceVariant }]}
      >
        We sent a verification code to{'\n'}
        <Text variant="bodyMedium" style={{ fontWeight: '600', color: theme.colors.onBackground }}>
          {email}
        </Text>
      </Text>

      <View style={styles.fieldGroup}>
        <FormTextInput
          autofill="one-time-code"
          label="Verification Code"
          placeholder="Enter 6-digit code"
          value={token}
          onChangeText={setToken}
          maxLength={6}
          autoFocus
        />
        <Button
          mode="contained"
          onPress={handleVerify}
          loading={loading}
          disabled={loading}
          contentStyle={styles.buttonContent}
        >
          Verify
        </Button>
        <Button mode="text" onPress={handleResend} disabled={loading || resendCooldown > 0}>
          {resendCooldown > 0 ? `Resend Code (${resendCooldown}s)` : 'Resend Code'}
        </Button>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: S.xl,
  },
  heading: {
    textAlign: 'center',
    marginBottom: S.sm,
  },
  subtitle: {
    textAlign: 'center',
    marginBottom: S.xl,
  },
  fieldGroup: {
    gap: S.md,
  },
  buttonContent: {
    minHeight: AUTH_BUTTON_MIN_HEIGHT,
  },
});
