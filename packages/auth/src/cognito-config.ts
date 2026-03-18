/**
 * Cognito configuration derived from environment variables.
 *
 * Required env vars:
 *   COGNITO_USER_POOL_ID — e.g. "us-east-1_AbCdEfGhI"
 *   COGNITO_CLIENT_ID    — App client ID (no secret — public client for SPA)
 *
 * Optional:
 *   AWS_REGION           — defaults to "us-east-1"
 *   COGNITO_DOMAIN       — custom domain for hosted UI / OAuth redirects
 */
export const cognitoConfig = {
  get userPoolId(): string {
    const id = process.env.COGNITO_USER_POOL_ID;
    if (!id) throw new Error("COGNITO_USER_POOL_ID is not set");
    return id;
  },

  get clientId(): string {
    const id = process.env.COGNITO_CLIENT_ID;
    if (!id) throw new Error("COGNITO_CLIENT_ID is not set");
    return id;
  },

  get region(): string {
    return process.env.AWS_REGION || "us-east-1";
  },

  /** Optional Cognito hosted UI domain (e.g. "auth.playaos.app") */
  get domain(): string | undefined {
    return process.env.COGNITO_DOMAIN;
  },

  /** JWKS endpoint for JWT verification */
  get jwksUrl(): string {
    return `https://cognito-idp.${this.region}.amazonaws.com/${this.userPoolId}/.well-known/jwks.json`;
  },

  /** Expected issuer claim in JWTs */
  get issuer(): string {
    return `https://cognito-idp.${this.region}.amazonaws.com/${this.userPoolId}`;
  },
};
