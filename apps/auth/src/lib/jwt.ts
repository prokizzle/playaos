import { MAX_TTL_SECONDS } from "@playa-os/auth";
import { importPKCS8, SignJWT } from "jose";

export interface IssueParams {
  profileId: string;
  orgId: string;
  role: "applicant" | "member" | "admin" | "super_admin";
  ttlSeconds: number;
}

export async function issuePlayaOSToken(p: IssueParams): Promise<string> {
  const pem = process.env.AUTH_JWT_PRIVATE_KEY;
  const kid = process.env.AUTH_JWT_KID;
  const issuer = process.env.AUTH_JWT_ISSUER ?? "https://auth.playaos.app";
  if (!pem) throw new Error("AUTH_JWT_PRIVATE_KEY is required");
  if (!kid) throw new Error("AUTH_JWT_KID is required");
  if (p.ttlSeconds <= 0 || p.ttlSeconds > MAX_TTL_SECONDS) {
    throw new Error(`ttlSeconds must be in (0, ${MAX_TTL_SECONDS}]; got ${p.ttlSeconds}`);
  }

  const privateKey = await importPKCS8(pem, "ES256");
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({
    scope: "embed",
    role: p.role,
    org: p.orgId,
  })
    .setProtectedHeader({ alg: "ES256", kid })
    .setIssuer(issuer)
    .setAudience(p.orgId)
    .setSubject(p.profileId)
    .setIssuedAt(now)
    .setExpirationTime(now + p.ttlSeconds)
    .sign(privateKey);
}
