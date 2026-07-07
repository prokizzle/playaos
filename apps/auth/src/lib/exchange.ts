import { dbAdmin, exchangeCodes } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

import { verifyPkceChallenge } from "./pkce";

const CODE_TTL_SECONDS = 60;

// External callers MUST collapse all failure variants into a single opaque
// error (per PLA-490 threat model E2 — prevents a redemption-state oracle).
// The internal discriminants here exist for security_events logging:
// `code_already_redeemed` in particular signals theft and should fire a
// chain-invalidation alert in PLA-572's /exchange route.
export type RedeemResult =
  | { ok: true; value: { orgId: string; profileId: string; returnTo: string } }
  | {
      ok: false;
      code: "code_not_found" | "code_already_redeemed" | "code_expired" | "pkce_mismatch" | "client_mismatch";
    };

export async function issueExchangeCode(params: {
  orgId: string;
  profileId: string;
  clientId: string;
  codeChallenge: string;
  returnTo: string;
}): Promise<string> {
  const code = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");

  return dbAdmin.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(exchangeCodes)
      .values({
        code,
        orgId: params.orgId,
        profileId: params.profileId,
        clientId: params.clientId,
        codeChallenge: params.codeChallenge,
        returnTo: params.returnTo,
        expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000).toISOString(),
      })
      .returning({ code: exchangeCodes.code });
    return inserted.code;
  });
}

export async function redeemExchangeCode(params: {
  code: string;
  codeVerifier: string;
  clientId: string;
}): Promise<RedeemResult> {
  return dbAdmin.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(exchangeCodes)
      .where(and(eq(exchangeCodes.code, params.code)))
      .for("update");

    const row = rows[0];
    if (!row) {
      return { ok: false, code: "code_not_found" } as const;
    }
    if (row.redeemedAt !== null) {
      // Theft signal: row exists but is already redeemed. External callers
      // must still surface this as a generic `invalid_grant` to the wire.
      return { ok: false, code: "code_already_redeemed" } as const;
    }
    if (new Date(row.expiresAt).getTime() <= Date.now()) {
      return { ok: false, code: "code_expired" } as const;
    }
    if (row.clientId !== params.clientId) {
      return { ok: false, code: "client_mismatch" } as const;
    }

    const pkceOk = await verifyPkceChallenge(params.codeVerifier, row.codeChallenge);
    if (!pkceOk) {
      return { ok: false, code: "pkce_mismatch" } as const;
    }

    await tx
      .update(exchangeCodes)
      .set({ redeemedAt: new Date().toISOString() })
      .where(eq(exchangeCodes.code, params.code));

    return {
      ok: true,
      value: {
        orgId: row.orgId,
        profileId: row.profileId,
        returnTo: row.returnTo,
      },
    };
  });
}
