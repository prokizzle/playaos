import Link from "next/link";

import {
  COMPANY_JURISDICTION,
  COMPANY_LEGAL_NAME,
  POLICY_LAST_UPDATED,
  PRIVACY_CONTACT_PATH,
  PRODUCT_NAME,
} from "@playa-os/portal-data/config/company";
import { getSupportContactEmail } from "@playa-os/portal-data/email/support-request";
import type { Metadata } from "next";

/**
 * Public terms of service (PLA-1051).
 *
 * Rewritten from inherited boilerplate that contradicted the product in three ways:
 *
 *   - it forbade users to "reverse engineer" or "commercially exploit" the app, while PlayaOS
 *     publishes @playaos/sdk, @playaos/api-client, @playaos/embed-sdk and a public MCP server
 *     precisely so people can build on it;
 *   - it carried a Return and Refund Policy for a product that charges nothing;
 *   - it promised arbitration after 60 days with no provider, rules, seat, fee allocation,
 *     class waiver or opt-out — unenforceable as drafted, and never ratified by the owner.
 *
 * A terms URL is REQUIRED for MCP-backed plugin submissions, so this is load-bearing for the
 * ChatGPT directory listing rather than decoration.
 */
export const metadata: Metadata = {
  title: "Terms of Service",
  description: `The terms governing use of ${PRODUCT_NAME}, operated by ${COMPANY_LEGAL_NAME}.`,
};

export default function TermsPage() {
  return (
    <div className="prose prose-sm max-w-3xl">
      <Terms />
    </div>
  );
}

function Terms() {
  const contactEmail = getSupportContactEmail();
  const contactLink = contactEmail ? (
    <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
  ) : (
    <Link href={PRIVACY_CONTACT_PATH}>our support page</Link>
  );

  return (
    <>
      <h1>Terms of Service</h1>
      <p className="text-base-content/60 text-sm">Last updated {POLICY_LAST_UPDATED}</p>

      <p>
        These Terms govern your use of {PRODUCT_NAME}, operated by {COMPANY_LEGAL_NAME} (&quot;we,&quot;
        &quot;our,&quot; or &quot;us&quot;). By using the Service you agree to them. If you do not agree, do not use the
        Service.
      </p>

      <h2>Definitions</h2>
      <ul>
        <li>
          <strong>Operator:</strong> {COMPANY_LEGAL_NAME}, an individual.
        </li>
        <li>
          <strong>Service:</strong> {PRODUCT_NAME}, operated by {COMPANY_LEGAL_NAME} — the website, the camp portals,
          the API, and the connectors.
        </li>
        <li>
          <strong>Camp:</strong> an organisation using the Service to run its membership and operations.
        </li>
        <li>
          <strong>You:</strong> a person using the Service, whether as a camp organiser or a member.
        </li>
      </ul>

      <h2>Your account</h2>
      <p>
        You need an account to use most of the Service. Keep your credentials secure and tell us promptly if you believe
        someone else has access. You are responsible for activity under your account. Provide accurate information and
        keep it current — camps rely on it for logistics and safety.
      </p>

      <h2>Cost</h2>
      <p>
        The Service is currently free. If we introduce paid plans we will say so clearly before any charge applies, and
        you will never be billed without agreeing first. Camps may collect dues from their members through the Service;
        those are the camp&apos;s charges, not ours, and any refund is a matter between you and your camp.
      </p>

      <h2>Camps and their data</h2>
      <p>
        Each camp controls its own roster and decides what to ask its members. We provide the software. Disputes about
        membership, dues, or camp decisions are between you and your camp — we do not arbitrate them. How we handle
        personal information is set out in our <Link href="/privacy">Privacy Policy</Link>.
      </p>

      <h2>Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>break the law, or use the Service to harm, harass, or impersonate anyone;</li>
        <li>access data belonging to a camp you are not a member of, or attempt to defeat access controls;</li>
        <li>disrupt the Service — no scraping at volume, denial-of-service, or circumventing rate limits;</li>
        <li>upload malware, or content you have no right to share;</li>
        <li>use another member&apos;s personal information for anything other than running your camp.</li>
      </ul>

      <h2>API, SDKs, and connectors</h2>
      <p>
        We publish an API, client SDKs, an embed SDK, and a Model Context Protocol server so you can build on the
        Service — that is deliberate and encouraged. Use of them is subject to these Terms, any documented rate limits,
        and the same acceptable-use rules above. API keys and access tokens are credentials: keep them secret, and do
        not embed them where others can extract them.
      </p>
      <p>
        If you connect an AI assistant, you are responsible for what you ask it to do with your camp&apos;s data, and
        the assistant provider&apos;s own terms and privacy policy apply to what it receives. See the{" "}
        <Link href="/privacy">Privacy Policy</Link> for exactly what is sent.
      </p>

      <h2>Your content</h2>
      <p>
        You keep ownership of what you put into the Service. You grant us the licence we need to host, store, and
        display it in order to operate the Service for you and your camp — nothing more. We do not sell it, and we do
        not use it to train AI models.
      </p>

      <h2>Availability</h2>
      <p>
        We aim to keep the Service running but do not guarantee uninterrupted availability. We may change, suspend, or
        discontinue features. If we plan to discontinue something camps depend on, we will give reasonable notice so
        rosters and records can be exported.
      </p>

      <h2>Termination</h2>
      <p>
        You may stop using the Service and close your account at any time — see our{" "}
        <Link href="/privacy">Privacy Policy</Link> for what happens to your data. We may suspend or terminate access if
        you materially breach these Terms, or where we must for legal or security reasons. We will tell you why unless
        we are legally prevented from doing so.
      </p>

      <h2>Disclaimer</h2>
      <p>
        The Service is provided &quot;as is&quot; and &quot;as available&quot;, without warranties of any kind, express
        or implied, to the maximum extent permitted by law. {PRODUCT_NAME} helps camps organise; it is not a safety
        system, and you should not rely on it as one — in particular, not in an emergency.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the maximum extent permitted by law, {COMPANY_LEGAL_NAME} is not liable for indirect, incidental, special,
        consequential, or punitive damages, or for lost data or profits, arising from your use of the Service. Nothing
        here limits liability that cannot be limited by law.
      </p>

      <h2>Changes to these Terms</h2>
      <p>
        We may update these Terms. If a change is material we will give at least 30 days&apos; notice before it takes
        effect. Continuing to use the Service after that means you accept the change.
      </p>

      <h2>Governing law</h2>
      <p>
        These Terms are governed by the laws of the State of {COMPANY_JURISDICTION}, without regard to its
        conflict-of-laws rules. Any dispute will be brought exclusively in the state or federal courts located in{" "}
        {COMPANY_JURISDICTION}, and both parties consent to their jurisdiction.
      </p>

      <h2>Contact</h2>
      <p>
        {COMPANY_LEGAL_NAME} — for questions about these Terms, reach {contactLink}.
      </p>
    </>
  );
}
