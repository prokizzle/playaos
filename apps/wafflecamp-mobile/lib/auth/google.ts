import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { logger } from '@/lib/logger';
import { supabase } from '@/lib/supabase';

WebBrowser.maybeCompleteAuthSession();

// Prevents concurrent openAuthSessionAsync calls (belt-and-suspenders on top of button disabled state)
let sessionActive = false;

function isWebBrowserStateError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message;
  return (
    msg.includes('ERR_WEB_BROWSER_REDIRECT') ||
    msg.includes("WebBrowser's auth session is in an invalid state")
  );
}

/**
 * Non-sensitive shape of an OAuth callback URL for diagnostics. Deliberately
 * omits the `code`, tokens, and any query/hash values — only the scheme/host/
 * path and presence booleans. The scheme/host is the key signal: a callback to
 * `wafflecamp:` means Supabase honored our redirect; an `https://<site-url>`
 * host means it bounced to the Site URL (redirect not in the allow-list), which
 * is why the app never receives a `code`.
 */
function describeCallback(rawUrl: string): Record<string, unknown> {
  try {
    const u = new URL(rawUrl);
    return {
      scheme: u.protocol,
      host: u.host,
      path: u.pathname,
      hasCode: u.searchParams.has('code'),
      hasAccessToken: new URLSearchParams(u.hash?.slice(1) || '').has('access_token'),
      hasRefreshToken: new URLSearchParams(u.hash?.slice(1) || '').has('refresh_token'),
      hasError: u.searchParams.has('error'),
      // Include the error *code* only when it matches the standard OAuth shape
      // (e.g. access_denied), so we never log an arbitrary query value.
      errorCode: /^[a-z_]{1,40}$/.test(u.searchParams.get('error') ?? '')
        ? u.searchParams.get('error')
        : undefined,
    };
  } catch {
    return { unparseable: true };
  }
}

export async function signInWithGoogle() {
  if (sessionActive) return;
  sessionActive = true;
  try {
    const redirectTo = Linking.createURL('/');

    // Recovery of an old invalid session can remove PKCE verifiers. Finish it first.
    await supabase.auth.initialize();

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: true,
      },
    });

    if (error) {
      logger.captureException(error, { context: 'google-oauth-init' });
      throw error;
    }

    // Diagnostic: capture the redirect we asked Supabase for. If Google sign-in
    // fails app-side, compare this against the callback's scheme/host below — a
    // mismatch means the redirect wasn't honored (allow-list gap).
    logger.info('Google OAuth init', {
      context: 'google-oauth',
      redirectScheme: (() => {
        try {
          return new URL(redirectTo).protocol;
        } catch {
          return redirectTo.slice(0, 24);
        }
      })(),
      hasAuthUrl: Boolean(data.url),
    });

    if (data.url) {
      const authorizationUrl = new URL(data.url);
      const challenge = authorizationUrl.searchParams.get('code_challenge');
      const method = authorizationUrl.searchParams.get('code_challenge_method');
      if (!challenge || (method !== 's256' && method !== 'plain')) {
        throw new Error('Secure sign-in could not be initialized. Please try again.');
      }
      if (method === 'plain') {
        // auth-js falls back to plain when Hermes has no crypto.subtle. Its
        // locally generated challenge is the stored verifier; hash it before
        // any browser request, without changing the SDK's verifier storage.
        const digest = await Crypto.digestStringAsync(
          Crypto.CryptoDigestAlgorithm.SHA256,
          challenge,
          {
            encoding: Crypto.CryptoEncoding.BASE64,
          },
        );
        authorizationUrl.searchParams.set(
          'code_challenge',
          digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
        );
        authorizationUrl.searchParams.set('code_challenge_method', 's256');
      }
      const result = await WebBrowser.openAuthSessionAsync(authorizationUrl.toString(), redirectTo);

      logger.info('Google OAuth callback', {
        context: 'google-oauth',
        resultType: result.type,
        ...(result.type === 'success' && result.url ? describeCallback(result.url) : {}),
      });

      if (result.type === 'success' && result.url) {
        // Supabase PKCE flow returns a code in query params
        const url = new URL(result.url);
        const code = url.searchParams.get('code');

        if (code) {
          const { error: sessionError } = data.flowId
            ? await supabase.auth.exchangeCodeForSession(code, { flowId: data.flowId })
            : await supabase.auth.exchangeCodeForSession(code);
          if (sessionError) {
            logger.captureException(sessionError, { context: 'google-code-exchange' });
            throw sessionError;
          }
          return;
        }

        // Never accept bearer tokens from an interceptable custom-scheme callback.
        // Log only the sanitized shape (no code/tokens). A non-app scheme/host
        // here is the tell that Supabase bounced the callback to the Site URL.
        logger.error('Google OAuth callback missing authorization code', {
          context: 'google-oauth',
          ...describeCallback(result.url),
        });
        throw new Error('Sign-in completed but no credentials were received. Please try again.');
      }
    }
  } catch (error) {
    // Redirect/invalid-state errors mean a session was already in-flight or user cancelled
    // mid-redirect. These are expected and should not surface a toast or hit Sentry.
    if (isWebBrowserStateError(error)) {
      logger.warn('Handled WebBrowser state error', { raw: (error as Error).message });
      return;
    }
    logger.captureException(error, { context: 'google-sign-in' });
    throw error;
  } finally {
    sessionActive = false;
  }
}

import * as Crypto from 'expo-crypto';
