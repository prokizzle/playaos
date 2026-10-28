import { FontAwesome } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Device from 'expo-device';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Divider, Text, TextInput, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import FormTextInput from '@/components/forms/FormTextInput';
import { signInWithGoogle } from '@/lib/auth/google';
import { openUrl } from '@/lib/browser';
import { supabase } from '@/lib/supabase';
import { URLS } from '@/lib/urls';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';

const MAX_EMAIL_LENGTH = 255;
const AUTH_BUTTON_MIN_HEIGHT = 52;

export default function SignInScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'otp' | 'password'>('otp');
  const [loading, setLoading] = useState(false);
  const showToast = useToastStore((s) => s.showToast);
  const theme = useTheme();
  const canUseAppleSignIn = Platform.OS === 'ios' && Device.isDevice;

  async function handleAppleSignIn() {
    if (loading) return;
    try {
      setLoading(true);
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      if (!credential.identityToken) throw new Error('No identity token');
      const { error } = await supabase.auth.signInWithIdToken({
        provider: 'apple',
        token: credential.identityToken,
      });
      if (error) throw error;
    } catch (e: unknown) {
      const err = e as { code?: string; message?: string };
      if (err.code === 'ERR_REQUEST_CANCELED') return;
      showToast(
        'error',
        getUserErrorMessage(e, 'apple-sign-in', 'Apple sign-in failed. Please try again.'),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    try {
      setLoading(true);
      await signInWithGoogle();
    } catch (e: unknown) {
      showToast(
        'error',
        getUserErrorMessage(e, 'google-sign-in', 'Google sign-in failed. Please try again.'),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailOTP() {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      showToast('error', 'Please enter your email address');
      return;
    }
    if (trimmedEmail.length > MAX_EMAIL_LENGTH) {
      showToast('error', 'Email address is too long');
      return;
    }
    try {
      setLoading(true);
      const { error } = await supabase.auth.signInWithOtp({ email: trimmedEmail });
      if (error) throw error;
      router.push({ pathname: '/(auth)/otp-verify', params: { email: trimmedEmail } });
    } catch (e: unknown) {
      showToast(
        'error',
        getUserErrorMessage(e, 'email-otp-send', 'Could not send verification code.'),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordSignIn() {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      showToast('error', 'Please enter email and password');
      return;
    }
    try {
      setLoading(true);
      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error) throw error;
    } catch (e: unknown) {
      showToast(
        'error',
        getUserErrorMessage(e, 'password-sign-in', 'Sign-in failed. Check email and password.'),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.logoSection}>
            <Image
              source={require('@/assets/images/camp/logo.png')}
              style={styles.logo}
              contentFit="contain"
            />
            <Text
              variant="bodyMedium"
              style={{ color: theme.colors.onSurfaceVariant, marginTop: 8 }}
            >
              Sign in to continue
            </Text>
          </View>

          <View style={styles.authSection}>
            {canUseAppleSignIn && (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                buttonStyle={
                  theme.dark
                    ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                    : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                }
                cornerRadius={12}
                onPress={handleAppleSignIn}
                style={styles.appleButton}
              />
            )}

            <Button
              mode="outlined"
              icon={({ size, color }) => <FontAwesome name="google" size={size} color={color} />}
              onPress={handleGoogleSignIn}
              disabled={loading}
              textColor={theme.colors.onSurface}
              contentStyle={styles.btnContent}
              labelStyle={styles.btnLabel}
            >
              Continue with Google
            </Button>

            <View style={styles.dividerRow}>
              <Divider style={styles.dividerLine} />
              <Text
                variant="labelSmall"
                style={{ color: theme.colors.onSurfaceVariant, marginHorizontal: 16 }}
              >
                OR
              </Text>
              <Divider style={styles.dividerLine} />
            </View>

            <FormTextInput
              label="Email Address"
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              autofill="email"
              testID="sign-in-email"
            />

            {authMode === 'otp' ? (
              <>
                <Button
                  mode="contained"
                  onPress={handleEmailOTP}
                  disabled={loading}
                  loading={loading}
                  contentStyle={styles.btnContent}
                  labelStyle={styles.btnLabel}
                >
                  {loading ? 'Sending…' : 'Send code'}
                </Button>
                <Button mode="text" onPress={() => setAuthMode('password')}>
                  I have a password
                </Button>
              </>
            ) : (
              <>
                <TextInput
                  mode="outlined"
                  label="Password"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="current-password"
                  textContentType="password"
                  testID="sign-in-password"
                />
                <Button
                  mode="contained"
                  onPress={handlePasswordSignIn}
                  disabled={loading}
                  loading={loading}
                  contentStyle={styles.btnContent}
                  labelStyle={styles.btnLabel}
                >
                  {loading ? 'Signing in…' : 'Sign in'}
                </Button>
                <Button mode="text" onPress={() => setAuthMode('otp')}>
                  Email me a code instead
                </Button>
              </>
            )}
          </View>

          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant, textAlign: 'center', marginTop: 24 }}
          >
            By continuing, you agree to our{' '}
            <Text
              variant="bodySmall"
              style={{ color: theme.colors.primary, textDecorationLine: 'underline' }}
              onPress={() => openUrl(URLS.terms)}
            >
              Terms of Service
            </Text>
            {' and '}
            <Text
              variant="bodySmall"
              style={{ color: theme.colors.primary, textDecorationLine: 'underline' }}
              onPress={() => openUrl(URLS.privacy)}
            >
              Privacy Policy
            </Text>
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  logoSection: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logo: {
    width: '70%' as any,
    aspectRatio: 180 / 56,
  },
  authSection: { gap: 12 },
  appleButton: { minHeight: AUTH_BUTTON_MIN_HEIGHT, width: '100%' },
  btnContent: { minHeight: AUTH_BUTTON_MIN_HEIGHT },
  btnLabel: { fontSize: 15 },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 4,
  },
  dividerLine: { flex: 1 },
});
