import { CardSection } from "@playa-os/portal-ui/ui/card-section";
import { CopyButton } from "@playa-os/portal-ui/ui/copy-button";

interface Props {
  url: string;
}

/**
 * Pure presentational — caller builds the URL from request headers (the portal
 * is multi-tenant, so an env-based URL would leak the Vercel preview).
 */
export function ReferralLink({ url }: Props) {
  return (
    <CardSection title="Your Referral Link">
      <p className="text-base-content/60">Share this link to invite friends to camp</p>
      <div className="flex gap-2">
        <code className="flex-1 overflow-hidden text-ellipsis rounded bg-base-200 px-3 py-2 text-sm">{url}</code>
        <CopyButton text={url} />
      </div>
    </CardSection>
  );
}
