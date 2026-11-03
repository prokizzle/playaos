import { z } from "zod";

import { createHmac, timingSafeEqual } from "node:crypto";

const payloadSchema = z
  .object({
    assignmentId: z.string().uuid(),
    shelterId: z.string().uuid(),
    ownerUserId: z.string().uuid(),
    orgId: z.string().uuid(),
    eventId: z.string().uuid().optional(),
    exp: z.number().int(),
  })
  .strict();
export type ShelterJoinToken = z.infer<typeof payloadSchema>;
function secret() {
  const value = process.env.TOKEN_SECRET;
  if (!value) throw new Error("TOKEN_SECRET env var is not set");
  return value;
}
export function signShelterJoinToken(payload: Omit<ShelterJoinToken, "exp">): string {
  const encoded = Buffer.from(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 7 * 24 * 3600 }),
  ).toString("base64url");
  return `${encoded}.${createHmac("sha256", secret()).update(encoded).digest("base64url")}`;
}
export function verifyShelterJoinToken(token: string, orgId: string): ShelterJoinToken | null {
  const [encoded, signature, extra] = token.split(".");
  if (!encoded || !signature || extra !== undefined) return null;
  const expected = createHmac("sha256", secret()).update(encoded).digest();
  const supplied = Buffer.from(signature, "base64url");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const parsed = payloadSchema.safeParse(JSON.parse(Buffer.from(encoded, "base64url").toString()));
    return parsed.success && parsed.data.orgId === orgId && parsed.data.exp > Math.floor(Date.now() / 1000)
      ? parsed.data
      : null;
  } catch {
    return null;
  }
}
