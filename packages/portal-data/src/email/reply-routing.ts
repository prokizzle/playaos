/**
 * Reply-To address that routes an applicant's reply back to their application thread.
 *
 * `RESEND_INBOUND_DOMAIN` is platform infrastructure (one inbound MX for every camp), not tenant
 * identity, so it is read directly rather than through the env-derived camp branding helper;
 * per-camp identity comes from `getOrgBranding(orgId)`. Returns null when inbound routing is not
 * configured, so callers never emit a malformed `reply-<id>@` address.
 */
export function applicationReplyAddress(applicationId: string): string | null {
  const domain = process.env.RESEND_INBOUND_DOMAIN?.trim();
  return domain ? `reply-${applicationId}@${domain}` : null;
}
