/**
 * Client-side auth operations using amazon-cognito-identity-js.
 *
 * These functions run in the browser and communicate directly with Cognito.
 * After successful auth, tokens are sent to a server endpoint to set httpOnly cookies.
 *
 * Replaces:
 *   - Custom login forms that used Clerk's useSignIn / useSignUp hooks
 *   - SSO callback handling from @clerk/nextjs
 */

import { AuthenticationDetails, CognitoUser, CognitoUserAttribute, CognitoUserPool } from "amazon-cognito-identity-js";

import { cognitoConfig } from "./cognito-config";
import type { AuthResult, CognitoTokens } from "./types";

/**
 * Get the configured CognitoUserPool instance.
 */
function getUserPool(): CognitoUserPool {
  return new CognitoUserPool({
    UserPoolId: cognitoConfig.userPoolId,
    ClientId: cognitoConfig.clientId,
  });
}

/**
 * Create a CognitoUser instance for the given email.
 */
function getCognitoUser(email: string): CognitoUser {
  return new CognitoUser({
    Username: email,
    Pool: getUserPool(),
  });
}

/**
 * Sign in with email and password.
 */
export async function signIn(email: string, password: string): Promise<AuthResult> {
  return new Promise((resolve) => {
    const user = getCognitoUser(email);
    const authDetails = new AuthenticationDetails({
      Username: email,
      Password: password,
    });

    user.authenticateUser(authDetails, {
      onSuccess: (session) => {
        const tokens: CognitoTokens = {
          accessToken: session.getAccessToken().getJwtToken(),
          idToken: session.getIdToken().getJwtToken(),
          refreshToken: session.getRefreshToken().getToken(),
        };
        resolve({ success: true, tokens });
      },
      onFailure: (err) => {
        resolve({ success: false, error: err.message || "Sign in failed" });
      },
      newPasswordRequired: () => {
        resolve({ success: false, error: "New password required" });
      },
    });
  });
}

/**
 * Sign up with email, password, and optional attributes.
 */
export async function signUp(
  email: string,
  password: string,
  attributes?: Record<string, string>,
): Promise<AuthResult> {
  return new Promise((resolve) => {
    const pool = getUserPool();

    const userAttributes: CognitoUserAttribute[] = [new CognitoUserAttribute({ Name: "email", Value: email })];

    if (attributes) {
      for (const [key, value] of Object.entries(attributes)) {
        userAttributes.push(new CognitoUserAttribute({ Name: key, Value: value }));
      }
    }

    pool.signUp(email, password, userAttributes, [], (err, result) => {
      if (err) {
        resolve({ success: false, error: err.message || "Sign up failed" });
        return;
      }
      if (!result?.userConfirmed) {
        resolve({ success: true, confirmationRequired: true });
      } else {
        resolve({ success: true });
      }
    });
  });
}

/**
 * Confirm sign-up with the verification code sent to the user's email.
 */
export async function confirmSignUp(email: string, code: string): Promise<AuthResult> {
  return new Promise((resolve) => {
    const user = getCognitoUser(email);

    user.confirmRegistration(code, true, (err) => {
      if (err) {
        resolve({ success: false, error: err.message || "Confirmation failed" });
        return;
      }
      resolve({ success: true });
    });
  });
}

/**
 * Resend the sign-up confirmation code.
 */
export async function resendConfirmationCode(email: string): Promise<AuthResult> {
  return new Promise((resolve) => {
    const user = getCognitoUser(email);

    user.resendConfirmationCode((err) => {
      if (err) {
        resolve({ success: false, error: err.message || "Failed to resend code" });
        return;
      }
      resolve({ success: true });
    });
  });
}

/**
 * Sign out the current user (local sign-out — clears client-side session).
 * Server-side cookie cleanup should be handled by calling a sign-out API endpoint.
 */
export async function signOut(): Promise<void> {
  const pool = getUserPool();
  const user = pool.getCurrentUser();
  if (user) {
    user.signOut();
  }
}

/**
 * Global sign out — revokes all tokens (invalidates refresh tokens server-side).
 */
export async function globalSignOut(): Promise<AuthResult> {
  return new Promise((resolve) => {
    const pool = getUserPool();
    const user = pool.getCurrentUser();

    if (!user) {
      resolve({ success: true });
      return;
    }

    user.getSession((sessionErr: Error | null) => {
      if (sessionErr) {
        // No valid session — already signed out
        resolve({ success: true });
        return;
      }

      user.globalSignOut({
        onSuccess: () => resolve({ success: true }),
        onFailure: (err) => resolve({ success: false, error: err.message }),
      });
    });
  });
}

/**
 * Initiate forgot-password flow — sends a verification code to the user's email.
 */
export async function forgotPassword(email: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const user = getCognitoUser(email);

    user.forgotPassword({
      onSuccess: () => resolve(),
      onFailure: (err) => reject(new Error(err.message || "Failed to initiate password reset")),
    });
  });
}

/**
 * Confirm forgot-password with the verification code and new password.
 */
export async function confirmForgotPassword(email: string, code: string, newPassword: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const user = getCognitoUser(email);

    user.confirmPassword(code, newPassword, {
      onSuccess: () => resolve(),
      onFailure: (err) => reject(new Error(err.message || "Failed to reset password")),
    });
  });
}

/**
 * Refresh the current session tokens.
 * Returns new tokens if the refresh token is still valid.
 */
export async function refreshToken(): Promise<AuthResult> {
  return new Promise((resolve) => {
    const pool = getUserPool();
    const user = pool.getCurrentUser();

    if (!user) {
      resolve({ success: false, error: "No current user" });
      return;
    }

    user.getSession(
      (
        err: Error | null,
        session: {
          isValid: () => boolean;
          getAccessToken: () => { getJwtToken: () => string };
          getIdToken: () => { getJwtToken: () => string };
          getRefreshToken: () => { getToken: () => string };
        } | null,
      ) => {
        if (err || !session) {
          resolve({ success: false, error: err?.message || "No valid session" });
          return;
        }

        if (session.isValid()) {
          const tokens: CognitoTokens = {
            accessToken: session.getAccessToken().getJwtToken(),
            idToken: session.getIdToken().getJwtToken(),
            refreshToken: session.getRefreshToken().getToken(),
          };
          resolve({ success: true, tokens });
        } else {
          resolve({ success: false, error: "Session is invalid" });
        }
      },
    );
  });
}

/**
 * Initiate federated (OAuth) sign-in by redirecting to the Cognito hosted UI.
 *
 * Supported providers: "Google" (more can be added as Cognito Identity Providers).
 * After auth, Cognito redirects back to the app with an authorization code.
 */
export function federatedSignIn(provider: "Google", redirectUri?: string): void {
  const domain = cognitoConfig.domain;
  if (!domain) {
    throw new Error("COGNITO_DOMAIN is not configured — required for federated sign-in");
  }

  const callbackUrl = redirectUri || `${window.location.origin}/login/sso-callback`;

  const params = new URLSearchParams({
    identity_provider: provider,
    redirect_uri: callbackUrl,
    response_type: "code",
    client_id: cognitoConfig.clientId,
    scope: "openid email profile",
  });

  window.location.href = `https://${domain}/oauth2/authorize?${params.toString()}`;
}

/**
 * Exchange an authorization code for tokens (used after OAuth redirect callback).
 */
export async function exchangeAuthorizationCode(code: string, redirectUri?: string): Promise<AuthResult> {
  const domain = cognitoConfig.domain;
  if (!domain) {
    return { success: false, error: "COGNITO_DOMAIN is not configured" };
  }

  const callbackUrl = redirectUri || `${window.location.origin}/login/sso-callback`;

  try {
    const response = await fetch(`https://${domain}/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: cognitoConfig.clientId,
        redirect_uri: callbackUrl,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { success: false, error: errorData.error_description || "Token exchange failed" };
    }

    const data = await response.json();

    const tokens: CognitoTokens = {
      accessToken: data.access_token,
      idToken: data.id_token,
      refreshToken: data.refresh_token,
    };

    return { success: true, tokens };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Token exchange failed" };
  }
}
