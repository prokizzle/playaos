import Link from "next/link";

import { FEATURE_SECTIONS } from "@/components/marketing/features-content";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { PlayaFeatureGrid } from "@/components/marketing/playa-feature-grid";
import { PlayaHero } from "@/components/marketing/playa-hero";
import { getMarketingLoginUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "A gift to the burner community",
  "PlayaOS gives every theme camp a free portal, every burner free playa tools plus an AI beta for ChatGPT and Claude, and every builder an API, SDKs, and UI kit to build a custom camp portal on hosted infrastructure.",
);

interface FreeTool {
  readonly title: string;
  readonly href: string;
  readonly body: string;
  readonly icon: string;
}

const FREE_TOOLS: ReadonlyArray<FreeTool> = [
  {
    title: "Packing list",
    href: "/packing",
    body: "The community-curated Burning Man packing list. Track have, need, and packed — down to which tote it's in.",
    icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
  },
  {
    title: "Marketplace",
    href: "/marketplace",
    body: "Bikes, shade structures, EL wire, rides. Post and browse listings from the community, no money changing hands required.",
    icon: "M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z",
  },
  {
    title: "Events",
    href: "/events",
    body: "Every registered event on playa, searchable before your phone loses signal at Gerlach.",
    icon: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
  },
  {
    title: "Art",
    href: "/art",
    body: "Art installations across Black Rock City, so you can plan the deep-playa rides that matter to you.",
    icon: "M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z",
  },
  {
    title: "Camp directory",
    href: "/directory",
    body: "Browse public theme camps, find the ones doing what you love, and see who is recruiting.",
    icon: "M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7",
  },
];

const AI_PROMPTS = [
  "What art is out past 10:00 & Esplanade this year?",
  "Add rebar caps to my packing list and mark the water jugs packed.",
  "Search the marketplace for a playa bike near Reno.",
] as const;

function DoorCard({
  eyebrow,
  title,
  body,
  cta,
  secondary,
}: {
  eyebrow: string;
  title: string;
  body: string;
  cta: { label: string; href: string; external?: boolean };
  secondary: { label: string; href: string; external?: boolean };
}) {
  const ctaClass =
    "inline-flex items-center justify-center rounded-full bg-[var(--playa-ember)] px-6 py-3 font-semibold text-[var(--playa-night)] transition hover:bg-[var(--playa-glow)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2";
  return (
    <div className="playa-card-glass flex flex-col rounded-3xl p-8 lg:p-10">
      <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">{eyebrow}</p>
      <h3 className="playa-display mt-3 font-semibold text-2xl text-[var(--playa-alkali)] sm:text-3xl">{title}</h3>
      <p className="mt-4 flex-1 text-[var(--playa-alkali)]/75 leading-relaxed">{body}</p>
      <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
        {cta.external ? (
          <a href={cta.href} className={ctaClass}>
            {cta.label}
          </a>
        ) : (
          <Link href={cta.href} className={ctaClass}>
            {cta.label}
          </Link>
        )}
        {secondary.external ? (
          <a
            href={secondary.href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--playa-alkali)]/80 text-sm underline-offset-4 transition hover:text-[var(--playa-alkali)] hover:underline"
          >
            {secondary.label} &rarr;
          </a>
        ) : (
          <Link
            href={secondary.href}
            className="font-medium text-[var(--playa-alkali)]/80 text-sm underline-offset-4 transition hover:text-[var(--playa-alkali)] hover:underline"
          >
            {secondary.label} &rarr;
          </Link>
        )}
      </div>
    </div>
  );
}

export default function MarketingHomePage() {
  const loginUrl = getMarketingLoginUrl();

  return (
    <>
      <PlayaHero
        eyebrow="Given, not sold"
        title={
          <>
            PlayaOS is a <span className="playa-ink-ember">gift</span> to the playa.
          </>
        }
        subtitle="A free portal for every theme camp. Free playa tools — and an AI beta for ChatGPT and Claude — for every burner. And the full API, SDKs, and UI kit for camps that would rather build their own. No tiers, no member caps, nothing held back."
        primaryCta={{ label: "Get your camp's free portal", href: loginUrl }}
        secondaryCta={{ label: "Join the AI app beta", href: "/ai" }}
      />

      {/* Three doors: camps, burners, and builders, equal weight */}
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="playa-display font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
              Three ways to take the gift
            </h2>
            <p className="mt-4 text-[var(--playa-alkali)]/75 text-lg">
              Run a camp of three hundred, pack for your first burn, or build your own portal from scratch — there's a
              door for you, and none of them costs anything.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-6 lg:grid-cols-3">
            <DoorCard
              eyebrow="For camps"
              title="Run your camp on a free portal"
              body="Your camp gets its own branded portal — roster, applications, dues, shelter, and shifts in one place, so the load stops landing on the same two leads every year. Set it up in an afternoon, invite your crew, and get your off-season back."
              cta={{ label: "Claim your portal", href: loginUrl, external: true }}
              secondary={{ label: "See everything inside", href: "/features" }}
            />
            <DoorCard
              eyebrow="For burners"
              title="Free tools, plus an AI beta"
              body="No camp required. The packing list, marketplace, events, art, and camp directory are free for everyone — on the web today, and in beta inside ChatGPT, Claude, and agent harnesses like OpenClaw and Hermes, where your assistant can manage your packing list and search the playa for you."
              cta={{ label: "Join the AI beta", href: "/ai" }}
              secondary={{ label: "Browse the free tools", href: "#free-tools" }}
            />
            <DoorCard
              eyebrow="For builders"
              title="Build your own portal on our rails"
              body="Rather build — or vibe-code — your camp's site yourself? Take the typed API, SDKs, UI kit, and embeddable widgets; we run the servers and manage the database. Your custom portal, your domain, our infrastructure. Point an AI coding agent at our docs and go."
              cta={{ label: "Start building", href: "/developers" }}
              secondary={{ label: "Read the developer docs", href: "https://docs.playaos.app", external: true }}
            />
          </div>
        </div>
      </section>

      <PlayaFeatureGrid
        eyebrow="For camps"
        heading="Everything a theme camp runs on"
        intro="Roster, applications, dues, shelter, shifts, and kitchen: the parts of camp that used to live in a spreadsheet, a Venmo thread, and a 400-message group chat."
        features={FEATURE_SECTIONS.map((section) => ({
          id: section.title,
          title: section.title,
          body: section.description,
          icon: section.icon,
        }))}
      />

      <section className="playa-band-sand px-4 pb-20 lg:px-8 lg:pb-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-[var(--playa-night)]/75 text-lg">
            Every feature, for camps of any size, at no cost — no member cap, no per-person charge, no paid tier waiting
            behind it.
          </p>
          <a
            href={loginUrl}
            className="mt-6 inline-flex items-center justify-center rounded-full bg-[var(--playa-burnt)] px-8 py-3.5 font-semibold text-[var(--playa-alkali)] transition hover:bg-[var(--playa-night)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-burnt)] focus-visible:outline-offset-2"
          >
            Get your camp's free portal
          </a>
        </div>
      </section>

      {/* Free tools for burners */}
      <section id="free-tools" className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">For burners</p>
            <h2 className="playa-display mt-3 font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
              Free tools for everyone headed to the dust
            </h2>
            <p className="mt-4 text-[var(--playa-alkali)]/75 text-lg">
              You don't need to belong to a camp — or spend a dollar — to use any of these. A free account saves your
              packing progress and lets you post to the marketplace.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FREE_TOOLS.map((tool) => (
              <Link
                key={tool.href}
                href={tool.href}
                className="playa-card-glass group rounded-2xl p-6 transition hover:-translate-y-0.5"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--playa-ember)]/15 text-[var(--playa-ember)]">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-6 w-6"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d={tool.icon} />
                  </svg>
                </div>
                <h3 className="mt-4 font-semibold text-[var(--playa-alkali)] text-lg">
                  {tool.title}{" "}
                  <span
                    aria-hidden="true"
                    className="text-[var(--playa-ember)] opacity-0 transition group-hover:opacity-100"
                  >
                    &rarr;
                  </span>
                </h3>
                <p className="mt-2 text-[var(--playa-alkali)]/70 text-sm leading-relaxed">{tool.body}</p>
              </Link>
            ))}

            {/* AI beta card completes the grid */}
            <Link
              href="/ai"
              className="playa-grain playa-dusk-panel group relative overflow-hidden rounded-2xl p-6 transition hover:-translate-y-0.5"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--playa-ember)]/20 text-[var(--playa-ember)]">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-6 w-6"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
              </div>
              <h3 className="mt-4 font-semibold text-[var(--playa-alkali)] text-lg">
                All of it, in your AI{" "}
                <span className="ml-1 rounded-full bg-[var(--playa-ember)] px-2 py-0.5 align-middle font-semibold text-[var(--playa-night)] text-xs uppercase tracking-wide">
                  Beta
                </span>
              </h3>
              <p className="mt-2 text-[var(--playa-alkali)]/80 text-sm leading-relaxed">
                Every tool on this page, inside ChatGPT and Claude. Join the beta and let your assistant do the
                looking-up.
              </p>
            </Link>
          </div>
        </div>
      </section>

      {/* AI beta spotlight */}
      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-6xl">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-2">
            <div>
              <p className="font-semibold text-[var(--playa-burnt-text)] text-sm uppercase tracking-[0.2em]">
                AI app beta
              </p>
              <h2 className="playa-display mt-3 font-semibold text-3xl text-[var(--playa-night)] sm:text-4xl">
                Take the playa into ChatGPT and Claude
              </h2>
              <p className="mt-4 text-[var(--playa-night)]/70 text-lg leading-relaxed">
                PlayaOS speaks MCP — the open protocol AI assistants use to reach real tools. Connect once with a free
                account and your assistant can search events and art, manage your packing list tote by tote, and browse
                the marketplace, right in the conversation.
              </p>
              <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                <Link
                  href="/ai"
                  className="inline-flex items-center justify-center rounded-full bg-[var(--playa-burnt)] px-8 py-3.5 font-semibold text-[var(--playa-alkali)] transition hover:bg-[var(--playa-night)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-burnt)] focus-visible:outline-offset-2"
                >
                  Join the AI beta
                </Link>
                <p className="text-[var(--playa-night)]/60 text-sm">Free account, two-minute setup.</p>
              </div>
              <p className="mt-4 text-[var(--playa-night)]/60 text-sm">
                Running an agent harness?{" "}
                <Link
                  href="/agents"
                  className="font-medium text-[var(--playa-burnt-text)] underline-offset-2 hover:underline"
                >
                  OpenClaw and Hermes setup
                </Link>{" "}
                &rarr;
              </p>
            </div>

            <ul className="space-y-4" aria-label="Example prompts">
              {AI_PROMPTS.map((prompt) => (
                <li
                  key={prompt}
                  className="playa-card-sand rounded-2xl rounded-bl-sm px-6 py-4 text-[var(--playa-night)]/85"
                >
                  <span className="mr-2 font-semibold text-[var(--playa-burnt-text)]" aria-hidden="true">
                    &ldquo;
                  </span>
                  {prompt}
                  <span className="ml-1 font-semibold text-[var(--playa-burnt-text)]" aria-hidden="true">
                    &rdquo;
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Gift ethos */}
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="playa-display text-[var(--playa-alkali)]/85 text-xl leading-relaxed sm:text-2xl">
            Black Rock City runs on gifts, and this is ours: the portal, the tools, the data, and the platform to build
            on, given freely. The hours you save go back into your camp and your art — not into admin, and not into a
            subscription.
          </p>
        </div>
      </section>

      <MarketingCta />
    </>
  );
}
