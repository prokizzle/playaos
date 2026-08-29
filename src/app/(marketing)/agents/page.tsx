import { CopyButton } from "@/components/marketing/copy-button";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "PlayaOS for OpenClaw and Hermes agents",
  "Set up PlayaOS in OpenClaw, Hermes, or any agent harness: connect the MCP server at api.playaos.app/mcp with a free personal key, or install the skill pack and CLI from the open-source ai-toolkit repo. Copyable setup prompts included.",
);

const MCP_URL = "https://api.playaos.app/mcp";
const TOOLKIT_REPO = "https://github.com/playaos/ai-toolkit";

function harnessPrompt(harness: string): string {
  return `Set up PlayaOS access for this ${harness} agent.

Preferred path — connect the PlayaOS MCP server:
- Endpoint: ${MCP_URL} (streamable HTTP)
- Auth: send the header "Authorization: Bearer pk_user_..." — I'll paste my
  personal key (free, from https://playaos.app/dashboard/developer)
- Then list the available playaos_* tools and confirm access by reading my
  packing list.

If this harness can't attach an MCP server, use the skill pack instead:
clone ${TOOLKIT_REPO} and follow skills/playaos/SKILL.md —
it documents key setup and the @playaos/cli commands that wrap the same API.

Once connected you can search Burning Man events and art, manage my packing
list (statuses and containers), browse and post to the marketplace, and answer
questions about camps I belong to. You only ever see what my account can see.`;
}

const FAQS = [
  {
    q: "Do OpenClaw and Hermes work with PlayaOS?",
    a: "Yes. Both harnesses speak MCP natively, so the recommended setup is the remote PlayaOS MCP server at api.playaos.app/mcp with a personal key — no install, always current. For harnesses or scripts that can't attach an MCP server, the open-source ai-toolkit repo ships a skill pack (skills/playaos/SKILL.md) and the @playaos/cli that wrap the same API.",
  },
  {
    q: "What can an agent do once it's connected?",
    a: "Search Burning Man events, art installations, the public camp directory, and the marketplace; manage your packing list down to which tote each item is in; post listings; and, for camps you belong to, answer questions about your shifts and campmates. An agent only ever sees what your account can see.",
  },
  {
    q: "Does it cost anything?",
    a: "No. A free PlayaOS account is all you need — there are no paid tiers. Requests are rate-limited to 60 per minute.",
  },
  {
    q: "Where do keys come from?",
    a: "Personal pk_user keys come from the developer dashboard at playaos.app/dashboard/developer. Camp-scoped pk_live keys (for building on a camp's data) come from the platform console under Developer → API Keys.",
  },
] as const;

function PromptCard({ harness }: { harness: string }) {
  const prompt = harnessPrompt(harness);
  return (
    <div className="playa-card-glass rounded-2xl p-6">
      <h3 className="font-semibold text-[var(--playa-alkali)] text-lg">{harness}</h3>
      <pre className="mt-4 overflow-x-auto whitespace-pre-wrap rounded-xl bg-[var(--playa-night-deep)] p-5 text-[var(--playa-alkali)]/85 text-xs leading-relaxed">
        <code>{prompt}</code>
      </pre>
      <div className="mt-4 flex justify-end">
        <CopyButton text={prompt} />
      </div>
    </div>
  );
}

export default function AgentsPage() {
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: { "@type": "Answer", text: faq.a },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: static JSON-LD built from local constants
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">
            For agent harnesses
          </p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            PlayaOS in OpenClaw and Hermes
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg leading-relaxed">
            The gift layer isn't just for chat apps. OpenClaw, Hermes, and any other agent harness can reach PlayaOS two
            ways: natively over MCP, or through the open-source skill pack and CLI. Paste one prompt and your agent sets
            itself up.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <a
              href="#prompts"
              className="inline-flex w-full items-center justify-center rounded-full bg-[var(--playa-ember)] px-8 py-3.5 font-semibold text-[var(--playa-night)] shadow-lg transition hover:bg-[var(--playa-glow)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2 sm:w-auto"
            >
              Get the setup prompts
            </a>
            <a
              href={TOOLKIT_REPO}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center rounded-full border border-[var(--playa-alkali)]/40 px-8 py-3.5 font-semibold text-[var(--playa-alkali)] transition hover:border-[var(--playa-alkali)]/70 hover:bg-[var(--playa-alkali)]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-alkali)] focus-visible:outline-offset-2 sm:w-auto"
            >
              ai-toolkit on GitHub
            </a>
          </div>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-5xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="playa-display font-semibold text-3xl text-[var(--playa-night)] sm:text-4xl">
              Two ways to plug in
            </h2>
          </div>
          <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="playa-card-sand rounded-2xl p-6">
              <h3 className="font-semibold text-[var(--playa-night)] text-lg">
                MCP server <span className="ml-1 font-normal text-[var(--playa-burnt-text)] text-sm">recommended</span>
              </h3>
              <p className="mt-2 text-[var(--playa-night)]/70 text-sm leading-relaxed">
                OpenClaw and Hermes both speak MCP natively. Point the harness at{" "}
                <code className="rounded bg-[var(--playa-night)]/10 px-1.5 py-0.5 text-xs">{MCP_URL}</code> with a
                personal <code className="rounded bg-[var(--playa-night)]/10 px-1.5 py-0.5 text-xs">pk_user</code> key
                and your agent gets the full, always-current tool surface — nothing to install or keep in sync.
              </p>
            </div>
            <div className="playa-card-sand rounded-2xl p-6">
              <h3 className="font-semibold text-[var(--playa-night)] text-lg">Skill pack + CLI</h3>
              <p className="mt-2 text-[var(--playa-night)]/70 text-sm leading-relaxed">
                For harnesses, scripts, and cron jobs that can't attach an MCP server, the{" "}
                <a
                  href={TOOLKIT_REPO}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[var(--playa-burnt-text)] underline-offset-2 hover:underline"
                >
                  playaos/ai-toolkit
                </a>{" "}
                repo ships{" "}
                <code className="rounded bg-[var(--playa-night)]/10 px-1.5 py-0.5 text-xs">
                  skills/playaos/SKILL.md
                </code>{" "}
                — a skill pack your agent can read — plus the{" "}
                <code className="rounded bg-[var(--playa-night)]/10 px-1.5 py-0.5 text-xs">@playaos/cli</code> with a
                stable JSON and exit-code contract, wrapping the same API.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section id="prompts" className="playa-band-night px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="playa-display font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
              Copy, paste, connected
            </h2>
            <p className="mt-4 text-[var(--playa-alkali)]/75 text-lg">
              One prompt per harness. Create a free account first so you have a personal key to hand over.
            </p>
          </div>
          <div className="mt-12 space-y-8">
            <PromptCard harness="OpenClaw" />
            <PromptCard harness="Hermes" />
          </div>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl">
          <h2 className="playa-display text-center font-semibold text-3xl text-[var(--playa-night)] sm:text-4xl">
            Agent setup FAQ
          </h2>
          <dl className="mt-12 space-y-8">
            {FAQS.map((faq) => (
              <div key={faq.q}>
                <dt className="font-semibold text-[var(--playa-night)] text-lg">{faq.q}</dt>
                <dd className="mt-2 text-[var(--playa-night)]/70 leading-relaxed">{faq.a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <MarketingCta />
    </>
  );
}
