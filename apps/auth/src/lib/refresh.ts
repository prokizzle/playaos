import { dbAdmin, refreshTokens, securityEvents } from "@playa-os/db";
import { eq, sql } from "drizzle-orm";

import { createHash, randomBytes } from "node:crypto";

const REFRESH_TTL_DAYS = 30;

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export interface IssueRefreshTokenParams {
  orgId: string;
  profileId: string;
  clientId: string;
  parentId?: string;
}

export async function issueRefreshToken(params: IssueRefreshTokenParams): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(raw);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();

  await dbAdmin.transaction(async (tx) => {
    await tx.insert(refreshTokens).values({
      tokenHash,
      orgId: params.orgId,
      profileId: params.profileId,
      clientId: params.clientId,
      parentId: params.parentId ?? null,
      expiresAt,
    });
  });

  return raw;
}

export type RedeemRefreshResult =
  | { ok: true; value: { id: string; orgId: string; profileId: string } }
  | { ok: false; code: "not_found" | "reuse_detected" | "expired" | "client_mismatch" };

/**
 * Redeem a refresh token. Single-use: the matching row's `used_at` is set in
 * the same transaction that reads it. If the row is already used, this signals
 * theft — the entire chain is invalidated (every row reachable via `parent_id`
 * up AND down from the reused row) and a `security_events` row is written.
 */
export async function redeemRefreshToken(params: { rawToken: string; clientId: string }): Promise<RedeemRefreshResult> {
  const tokenHash = hashToken(params.rawToken);

  return dbAdmin.transaction(async (tx) => {
    const rows = await tx.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, tokenHash)).for("update");

    const row = rows[0];
    if (!row) return { ok: false, code: "not_found" } as const;

    if (row.usedAt !== null || row.invalidatedAt !== null) {
      // Theft signal — kill the whole chain (recursive CTE up + down from `row.id`).
      await tx.execute(sql`
        WITH RECURSIVE chain AS (
          SELECT id, parent_id FROM refresh_tokens WHERE id = ${row.id}
          UNION
          SELECT rt.id, rt.parent_id FROM refresh_tokens rt
          INNER JOIN chain c ON rt.parent_id = c.id OR rt.id = c.parent_id
        )
        UPDATE refresh_tokens SET invalidated_at = now() WHERE id IN (SELECT id FROM chain) AND invalidated_at IS NULL
      `);

      await tx.insert(securityEvents).values({
        orgId: row.orgId,
        profileId: row.profileId,
        clientId: row.clientId,
        eventType: "refresh_reuse_detected",
        metadata: { tokenId: row.id, parentId: row.parentId },
      });

      return { ok: false, code: "reuse_detected" } as const;
    }

    if (new Date(row.expiresAt).getTime() <= Date.now()) {
      return { ok: false, code: "expired" } as const;
    }

    if (row.clientId !== params.clientId) {
      return { ok: false, code: "client_mismatch" } as const;
    }

    await tx.update(refreshTokens).set({ usedAt: new Date().toISOString() }).where(eq(refreshTokens.id, row.id));

    return {
      ok: true,
      value: { id: row.id, orgId: row.orgId, profileId: row.profileId },
    };
  });
}
