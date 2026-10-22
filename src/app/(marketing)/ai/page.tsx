import Link from "next/link";

import { HOSTED_MCP_URL } from "@playa-os/shared/developer-setup";

import { MarketingCta } from "@/components/marketing/marketing-cta";
import { getMarketingLoginUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "PlayaOS AI beta — ChatGPT and Claude",
  "Bring the playa into your AI assistant. The PlayaOS beta connects ChatGPT, Claude, and any MCP client to Burning Man events, art, the packing list, the marketplace, and your camps — free.",
);

const MCP_URL = HOSTED_MCP_URL;

const CAPABILITIES = [
  {
    title: "Ask the playa",
    body: "Search registered events and art installations, pull playa stats, and search the official theme-camp registry — without opening a browser tab.",
    icon: "M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z",
  },
  {
    title: "Pack by conversation",
    body: "Your assistant reads the community packing list plus your own items, sets have / need / packed / camp-has, and tracks which bag or tote everything lives in.",
    icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
  },
  {
    title: "Trade and find",
    body: "Search the public marketplace and post your own listings — a bike, a shade structure, a ride share — straight from the chat.",
    icon: "M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z",
  },
  {
    title: "Your camps, in scope",
    body: "Belong to a camp on PlayaOS? Ask about your shifts and campmates. Your assistant sees exactly what you can see — no more, no less.",
    icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z",
  },
] as const;

const PROMPTS = [
  "What art installations are out in deep playa this year?",
  "Add rebar caps and a dust mask to my packing list.",
  "Which of my packing items aren't in a tote yet?",
  "Search the PlayaOS marketplace for a playa bike.",
  "When is my next kitchen shift?",
] as const;

function StepNumber({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--playa-ember)] font-semibold text-[var(--playa-night)]"
    >
      {n}
    </span>
  );
}

export default function AiBetaPage() {
  const loginUrl = getMarketingLoginUrl();

  return (
    <>
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">Beta</p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            The playa, in your AI assistant
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg leading-relaxed">
            PlayaOS is an MCP server — the open protocol assistants use to reach real tools. Connect it to ChatGPT or
            Claude and your assistant can search events and art, run your packing list, browse the marketplace, and
            answer questions about your camps. Free, like the rest of the gift.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <a
              href={loginUrl}
              className="inline-flex w-full items-center justify-center rounded-full bg-[var(--playa-ember)] px-8 py-3.5 font-semibold text-[var(--playa-night)] shadow-lg transition hover:bg-[var(--playa-glow)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2 sm:w-auto"
            >
              Create a free account
            </a>
            <a
              href="#connect"
              className="inline-flex w-full items-center justify-center rounded-full border border-[var(--playa-alkali)]/40 px-8 py-3.5 font-semibold text-[var(--playa-alkali)] transition hover:border-[var(--playa-alkali)]/70 hover:bg-[var(--playa-alkali)]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-alkali)] focus-visible:outline-offset-2 sm:w-auto"
            >
              How to connect
            </a>
          </div>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="playa-display font-semibold text-3xl text-[var(--playa-night)] sm:text-4xl">
              What your assistant can do
            </h2>
          </div>
          <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2">
            {CAPABILITIES.map((cap) => (
              <div key={cap.title} className="playa-card-sand rounded-2xl p-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--playa-burnt)]/12 text-[var(--playa-burnt)]">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-6 w-6"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d={cap.icon} />
                  </svg>
                </div>
                <h3 className="mt-4 font-semibold text-[var(--playa-night)] text-lg">{cap.title}</h3>
                <p className="mt-2 text-[var(--playa-night)]/70 text-sm leading-relaxed">{cap.body}</p>
              </div>
            ))}
          </div>

          <div className="mx-auto mt-12 max-w-2xl">
            <h3 className="text-center font-semibold text-[var(--playa-burnt-text)] text-sm uppercase tracking-[0.2em]">
              Things to try
            </h3>
            <ul className="mt-6 space-y-3">
              {PROMPTS.map((prompt) => (
                <li
                  key={prompt}
                  className="playa-card-sand rounded-2xl rounded-bl-sm px-5 py-3 text-[var(--playa-night)]/85 text-sm sm:text-base"
                >
                  &ldquo;{prompt}&rdquo;
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="connect" className="playa-band-night px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="playa-display font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
              Join the beta in three steps
            </h2>
          </div>

          <ol className="mt-12 space-y-6">
            <li className="playa-card-glass flex flex-col gap-4 rounded-2xl p-6 sm:flex-row sm:gap-6">
              <StepNumber n={1} />
              <div>
                <h3 className="font-semibold text-[var(--playa-alkali)] text-lg">Create a free PlayaOS account</h3>
                <p className="mt-2 text-[var(--playa-alkali)]/70 text-sm leading-relaxed">
                  The gift-layer data is public, but access to it isn't anonymous — every tool needs an account, so your
                  packing list and listings are yours.{" "}
                  <a
                    href={loginUrl}
                    className="font-medium text-[var(--playa-ember)] underline-offset-2 hover:underline"
                  >
                    Sign up here
                  </a>
                  ; it takes a minute and costs nothing.
                </p>
              </div>
            </li>

            <li className="playa-card-glass flex flex-col gap-4 rounded-2xl p-6 sm:flex-row sm:gap-6">
              <StepNumber n={2} />
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-[var(--playa-alkali)] text-lg">Connect your assistant</h3>
                <div className="mt-4 space-y-5 text-[var(--playa-alkali)]/70 text-sm leading-relaxed">
                  <div>
                    <h4 className="font-semibold text-[var(--playa-alkali)]">ChatGPT</h4>
                    <p className="mt-1">
                      Enable developer mode under{" "}
                      <span className="text-[var(--playa-alkali)]/90">
                        Settings &rarr; Apps &rarr; Advanced settings
                      </span>
                      , create an app with the URL below, and pick OAuth — ChatGPT walks you through signing in. Packing
                      items even render as rich interactive cards.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-[var(--playa-alkali)]">Claude</h4>
                    <p className="mt-1">
                      In Claude.ai or Claude Desktop, go to{" "}
                      <span className="text-[var(--playa-alkali)]/90">
                        Customize &rarr; Connectors &rarr; Add custom connector
                      </span>
                      , name it <span className="text-[var(--playa-alkali)]/90">PlayaOS</span>, and paste the URL below.
                    </p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-[var(--playa-alkali)]">OpenClaw, Hermes &amp; agent harnesses</h4>
                    <p className="mt-1">
                      Agent harnesses connect over the same MCP endpoint, or via the open-source skill pack and CLI —{" "}
                      <Link
                        href="/agents"
                        className="font-medium text-[var(--playa-ember)] underline-offset-2 hover:underline"
                      >
                        copyable setup prompts here
                      </Link>
                      .
                    </p>
                  </div>
                  <div>
                    <h4 className="font-semibold text-[var(--playa-alkali)]">Claude Code &amp; other MCP clients</h4>
                    <pre className="mt-2 overflow-x-auto rounded-xl bg-[var(--playa-night-deep)] p-4 text-[var(--playa-alkali)]/85 text-xs">
                      <code>claude mcp add --transport http playaos-public {MCP_URL}</code>
                    </pre>
                  </div>
                  <p>
                    The endpoint for all of them:{" "}
                    <code className="rounded bg-[var(--playa-night-deep)] px-2 py-1 text-[var(--playa-ember)] text-xs">
                      {MCP_URL}
                    </code>
                  </p>
                </div>
              </div>
            </li>

            <li className="playa-card-glass flex flex-col gap-4 rounded-2xl p-6 sm:flex-row sm:gap-6">
              <StepNumber n={3} />
              <div>
                <h3 className="font-semibold text-[var(--playa-alkali)] text-lg">Ask away</h3>
                <p className="mt-2 text-[var(--playa-alkali)]/70 text-sm leading-relaxed">
                  Start with &ldquo;Using PlayaOS, what events are on playa this year?&rdquo; and go from there. Your
                  assistant only ever sees what your account can see — connecting it never widens access to a camp.
                </p>
              </div>
            </li>
          </ol>

          <p className="mx-auto mt-10 max-w-2xl text-center text-[var(--playa-alkali)]/60 text-sm leading-relaxed">
            It's a beta: expect rough edges, and a rate limit of 60 requests a minute. Clients that don't do OAuth can
            use a personal key from your{" "}
            <Link
              href="/dashboard/developer"
              className="font-medium text-[var(--playa-ember)] underline-offset-2 hover:underline"
            >
              developer dashboard
            </Link>
            . Found something broken or missing?{" "}
            <a
              href="mailto:hello@playaos.app"
              className="font-medium text-[var(--playa-ember)] underline-offset-2 hover:underline"
            >
              Tell us
            </a>
            .
          </p>
        </div>
      </section>

      <MarketingCta />
    </>
  );
}
