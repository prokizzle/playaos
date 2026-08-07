import Link from "next/link";

import {
  COMPANY_LEGAL_NAME,
  POLICY_LAST_UPDATED,
  PRIVACY_CONTACT_PATH,
  PRODUCT_NAME,
} from "@playa-os/portal-data/config/company";
import { getSupportContactEmail } from "@playa-os/portal-data/email/support-request";
import type { Metadata } from "next";

/**
 * Public privacy policy (PLA-1051).
 *
 * Rewritten from the inherited waffles-admin boilerplate, which was inaccurate in ways that
 * mattered: it granted itself permission to share personal data with "advertisers, contest
 * sponsors, promotional and marketing partners" — PlayaOS has no advertising integrations at
 * all, and the same page said "We do not sell the Personal Information of our users" 80 lines
 * later. It listed three categories of collected data when `profiles` holds far more, and it
 * implied card data reached our systems when checkout is a Givebutter iframe.
 *
 * It also predated the MCP server entirely. OpenAI's plugin guidelines make that an enumerated
 * rejection reason: "Your plugin returns user-related data types that are not disclosed in your
 * privacy policy." Their stated minimum is categories of data, purposes, categories of
 * recipients, retention timelines, and user controls — all five are covered below.
 *
 * Every factual claim here is checked against the code:
 *   - collected fields      → `profiles` schema (packages/db/src/schema)
 *   - recipients            → integrations that actually receive data, not everything in package.json
 *   - the connector section → `shapeMember()` in packages/mcp/src/tools/camp-read.ts
 *   - deletion              → `deactivateGlobalAccount` (packages/db/src/queries/public-account.ts)
 * Keep it that way — a policy that drifts from the code is the defect this replaced.
 */
export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${COMPANY_LEGAL_NAME} collects, uses, and discloses personal information in ${PRODUCT_NAME}.`,
};

export default function PrivacyPage() {
  return (
    <div className="prose prose-sm max-w-3xl">
      <PrivacyPolicy />
    </div>
  );
}

function PrivacyPolicy() {
  const contactEmail = getSupportContactEmail();
  const contactLink = contactEmail ? (
    <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
  ) : (
    <Link href={PRIVACY_CONTACT_PATH}>our support page</Link>
  );

  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="text-base-content/60 text-sm">Last updated {POLICY_LAST_UPDATED}</p>

      <p>
        {COMPANY_LEGAL_NAME} (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) operates {PRODUCT_NAME}, software that
        Burning Man theme camps use to run their membership, dues, shifts, and logistics. This policy explains what
        personal information {PRODUCT_NAME} collects, why, who receives it, how long we keep it, and what you can do
        about it.
      </p>
      <p>
        <strong>Two roles.</strong> Each camp decides what to ask its members and how to run its roster — the camp is
        the controller of its members&apos; data, and we process it on the camp&apos;s behalf. We are the controller of
        the account you use to sign in and of the operational records we keep to run the Service.
      </p>

      <h2>What we collect</h2>
      <p>
        Only what a camp needs to operate. Most fields are optional and camps choose which to ask for, so you may never
        be asked for many of these.
      </p>
      <ul>
        <li>
          <strong>Account:</strong> your email address, and a password held by our authentication provider. We never see
          your password.
        </li>
        <li>
          <strong>Profile:</strong> name, playa name, phone number, date of birth, home city, profile photo, short bio,
          social handles, t-shirt size.
        </li>
        <li>
          <strong>Emergency contact:</strong> the name, phone number, and relationship of someone to contact on your
          behalf. That is information about another person, provided by you — please make sure they are comfortable with
          you sharing it.
        </li>
        <li>
          <strong>Health-related details, where a camp asks for them:</strong> dietary restrictions, allergies, and
          whether you carry an epinephrine auto-injector. Camps collect this to feed you safely and to respond in an
          emergency. It is optional, visible only to that camp&apos;s organisers, and <strong>never</strong> sent to an
          AI assistant.
        </li>
        <li>
          <strong>Camp participation:</strong> application answers, membership status and role, shift signups and
          skills, shelter and vehicle details, dues and payment records.
        </li>
        <li>
          <strong>Communication preferences:</strong> whether you have opted in to email, SMS, WhatsApp, or push
          notifications.
        </li>
        <li>
          <strong>Technical:</strong> IP address, browser and device information, and timestamps, recorded in server and
          error logs.
        </li>
      </ul>
      <p>
        <strong>We do not collect</strong> payment card numbers, government identifiers such as social security numbers,
        or protected health information as defined by HIPAA. Card details are entered directly with our payment
        processor and never reach our systems.
      </p>

      <h2>Why we use it</h2>
      <ul>
        <li>To run the Service: sign you in, show you your camp, and process applications, dues, and shifts.</li>
        <li>To send transactional messages — application updates, payment confirmations, shift reminders.</li>
        <li>To let a camp&apos;s organisers administer their own camp.</li>
        <li>To keep the Service secure and working: diagnose errors, prevent abuse, enforce rate limits.</li>
        <li>To meet legal and accounting obligations.</li>
      </ul>
      <p>
        We do <strong>not</strong> sell your personal information, share it with advertisers or data brokers, or use it
        to train AI models.
      </p>

      <h2>Who receives it</h2>
      <p>We share personal information only with these categories of recipient.</p>
      <ul>
        <li>
          <strong>Your camp&apos;s organisers</strong> — the people running the camp you applied to or joined.
        </li>
        <li>
          <strong>Infrastructure and hosting providers</strong> — to store data and serve the application.
        </li>
        <li>
          <strong>Email delivery providers</strong> — to send the transactional messages above.
        </li>
        <li>
          <strong>Payment processors</strong> — to collect camp dues. They receive your name, email, and the amount;
          card details go to them directly, never through us.
        </li>
        <li>
          <strong>Error-monitoring providers</strong> — to receive diagnostic reports when something breaks.
        </li>
        <li>
          <strong>An AI assistant you choose to connect</strong> — only if you connect one, and only the data described
          below.
        </li>
        <li>
          <strong>Authorities</strong> — where we are legally required to disclose.
        </li>
      </ul>

      <h2 id="ai-assistants">Connecting an AI assistant (ChatGPT and other MCP clients)</h2>
      <p>
        {PRODUCT_NAME} offers an optional connector that lets an AI assistant such as ChatGPT read and act on your camp
        data on your behalf. It is off unless you connect it, and you can disconnect it at any time from the assistant.
      </p>
      <p>
        Connecting requires you to sign in and authorise access. When you then ask the assistant something that needs
        your camp data, it requests that data from us and we return only the fields needed to answer:
      </p>
      <ul>
        <li>
          <strong>Public Burning Man information</strong> — events, art installations, the camp directory, the
          marketplace, the packing list. No personal data.
        </li>
        <li>
          <strong>Your own records</strong> — the camps you belong to, your marketplace listings, your packing list.
        </li>
        <li>
          <strong>Camp records, if you are an organiser</strong> — for each member: internal id, name, first and last
          name, email address, role, membership status, playa name, and year joined. Plus shift schedules and pending
          applications.
        </li>
      </ul>
      <p>
        <strong>Two things to understand before connecting.</strong>
      </p>
      <ul>
        <li>
          If you are a camp organiser, using the connector sends{" "}
          <strong>other members&apos; names and email addresses</strong> to the AI provider — not only your own data.
          Treat it as you would exporting a roster.
        </li>
        <li>
          The AI provider is an <strong>independent controller</strong> of what you send it. Once data reaches your
          assistant, that provider&apos;s privacy policy governs how it is handled, how long it is kept, and whether it
          contributes to their model training. We have no control over that. Read their policy before connecting.
        </li>
      </ul>
      <p>
        The connector deliberately returns <strong>no</strong> dietary restrictions, allergies, epinephrine-injector
        status, dates of birth, phone numbers, emergency contacts, or photographs. Write actions — approving a member,
        posting a listing — require a separate confirmation step.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>
          <strong>While your account is active</strong>, and while your camp continues to use {PRODUCT_NAME}.
        </li>
        <li>
          <strong>24 months after an account is closed</strong> or a camp stops using the Service, after which we delete
          or de-identify it. Camps often skip a year and return, and this avoids destroying a roster meanwhile.
        </li>
        <li>
          <strong>Financial and transaction records: 7 years</strong>, as accounting and tax rules require.
        </li>
        <li>
          <strong>Error and diagnostic logs: 90 days.</strong>
        </li>
      </ul>

      <h2>Your choices</h2>
      <ul>
        <li>
          <strong>See and correct your data</strong> — most of it is editable in your profile at any time.
        </li>
        <li>
          <strong>Close your account</strong> — contact us and we will close it. Closing deactivates the account
          immediately, so it can no longer be signed in to or used. We then delete or de-identify your personal
          information on request, except records we must keep — for example the financial records above.
        </li>
        <li>
          <strong>Get a copy</strong> — ask and we will provide the personal information we hold about you.
        </li>
        <li>
          <strong>Opt out of non-essential email</strong> — every marketing message carries an unsubscribe link.
          Transactional messages about your membership are not marketing and continue.
        </li>
        <li>
          <strong>Disconnect an AI assistant</strong> — revoke access from within the assistant at any time.
        </li>
      </ul>
      <p>
        Depending on where you live you may have further rights — access, correction, deletion, portability,
        restriction, objection, and the right not to be discriminated against for exercising them. To exercise any of
        them, contact {contactLink}. We do not sell personal information, so there is nothing to opt out of.
      </p>

      <h2>Cookies</h2>
      <p>
        We use a small number of strictly necessary cookies. The main one keeps you signed in and identifies your
        session — it is personal data, and the Service cannot work without it. We do not use advertising or cross-site
        tracking cookies.
      </p>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit and at rest. Access is restricted by role, and each camp&apos;s data is isolated
        from every other camp&apos;s at the database level. No system is perfectly secure, but we work to keep this one
        sound and to fix problems promptly.
      </p>

      <h2>Children</h2>
      <p>
        {PRODUCT_NAME} is not intended for children under 16, and we do not knowingly collect their personal
        information. If you believe a child has given us personal information, contact {contactLink} and we will delete
        it.
      </p>

      <h2>International transfers</h2>
      <p>
        We operate from the United States and our providers may process data there. If you use the Service from
        elsewhere, your information will be transferred to and processed in the United States.
      </p>

      <h2>Changes</h2>
      <p>
        We will update this policy when the Service changes, and revise the date above. If a change materially affects
        how we handle your information, we will tell you before it takes effect.
      </p>

      <h2>Contact us</h2>
      <p>
        {COMPANY_LEGAL_NAME} — for questions about this policy, or to exercise any right described above, reach{" "}
        {contactLink}.
      </p>
    </>
  );
}
