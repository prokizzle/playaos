import { issuePlayaOSToken } from "./jwt";
import { getProfileRole } from "./profiles";
import { issueRefreshToken } from "./refresh";

export interface IssueSessionTokensParams {
  profileId: string;
  orgId: string;
  clientId: string;
  requiresShortSession: boolean;
  /** When true, mint a rotating refresh token (confidential clients only). */
  withRefreshToken: boolean;
  refreshParentId?: string;
}

export interface SessionTokens {
  idToken: string;
  expiresAt: string;
  refreshToken?: string;
}

export async function issueSessionTokens(params: IssueSessionTokensParams): Promise<SessionTokens> {
  const role = await getProfileRole(params.profileId, params.orgId);
  const ttlSeconds = params.requiresShortSession ? 300 : 900;
  const idToken = await issuePlayaOSToken({
    profileId: params.profileId,
    orgId: params.orgId,
    role,
    ttlSeconds,
  });
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  if (!params.withRefreshToken) {
    return { idToken, expiresAt };
  }

  const refreshToken = await issueRefreshToken({
    orgId: params.orgId,
    profileId: params.profileId,
    clientId: params.clientId,
    parentId: params.refreshParentId,
  });

  return { idToken, expiresAt, refreshToken };
}
