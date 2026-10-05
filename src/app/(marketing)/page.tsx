import Link from "next/link";

import { FEATURE_SECTIONS } from "@/components/marketing/features-content";
import { MarketingLogo } from "@/components/marketing/marketing-logo";
import { getMarketingLoginUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Free Camp Management Software for Burning Man Theme Camps",
  "PlayaOS is free camp management software for Burning Man theme camps. Manage rosters, applications, dues, shelters, shifts, and kitchen operations in one branded portal. Every feature is free for camps of any size.",
);

interface FreeTool {
  readonly title: string;
  readonly href: string;
  readonly body: string;
}

const FREE_TOOLS: ReadonlyArray<FreeTool> = [
  {
    title: "Packing list",
    href: "/packing",
    body: "The community-curated Burning Man packing list. Track have, need, and packed — down to which tote it's in.",
  },
  {
    title: "Marketplace",
    href: "/marketplace",
    body: "Bikes, shade structures, EL wire, rides. Post and browse listings from the community, no money changing hands required.",
  },
  {
    title: "Events",
    href: "/events",
    body: "Every registered event on playa, searchable before your phone loses signal at Gerlach.",
  },
  {
    title: "Art",
    href: "/art",
    body: "Art installations across Black Rock City, so you can plan the deep-playa rides that matter to you.",
  },
  {
    title: "Camp directory",
    href: "/directory",
    body: "Browse public theme camps, find the ones doing what you love, and see who is recruiting.",
  },
];

const AI_PROMPTS = [
  "What art is out past 10:00 & Esplanade this year?",
  "Add rebar caps to my packing list and mark the water jugs packed.",
  "Search the marketplace for a playa bike near Reno.",
] as const;

export default function MarketingHomePage() {
  const loginUrl = getMarketingLoginUrl();

  return (
    <div className="playa-home">
      <section className="home-section home-hero">
        <div className="home-shell home-split home-hero-grid">
          <div className="home-copy">
            <p className="home-kicker">Made for Burning Man theme camp leads</p>
            <h1 className="home-title">Run your camp in one free portal.</h1>
            <p className="home-lede">
              PlayaOS is free camp management software for Burning Man theme camps. Manage rosters, applications, dues,
              shelter assignments, shifts, and kitchen operations in one branded portal. Every feature is included for
              camps of any size, with no paid tiers or member caps.
            </p>
            <div className="home-actions">
              <a className="home-button home-button-primary" href={loginUrl}>
                Get your camp&apos;s free portal
              </a>
              <Link className="home-text-link" href="/features">
                See all camp features <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>
          <div className="home-hero-mark" aria-hidden="true">
            <MarketingLogo className="home-hero-logo" sizes="(min-width: 80rem) 176px, 128px" />
            <span className="home-hero-rule" />
            <span className="home-hero-statement">
              <span>Built for camp life.</span>
              <span className="home-hero-gift">Freely given.</span>
            </span>
          </div>
        </div>
      </section>

      <section className="home-section home-camp" aria-labelledby="home-camp-title">
        <div className="home-shell home-split">
          <div className="home-copy home-section-intro">
            <h2 className="home-heading" id="home-camp-title">
              Everything a theme camp runs on.
            </h2>
            <p className="home-body">
              Roster, applications, dues, shelter, shifts, and kitchen: the parts of camp that used to live in a
              spreadsheet, a Venmo thread, and a 400-message group chat.
            </p>
            <p className="home-body home-secondary-copy">
              Every feature, for camps of any size, at no cost — no member cap, no per-person charge, no paid tier
              waiting behind it.
            </p>
            <a className="home-button home-button-dark" href={loginUrl}>
              Get your camp&apos;s free portal
            </a>
          </div>
          <ul className="home-feature-list">
            {FEATURE_SECTIONS.map((section) => (
              <li key={section.title}>
                <h3>{section.title}</h3>
                <p>{section.description}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="home-section home-paths" aria-labelledby="home-paths-title">
        <div className="home-shell home-split">
          <div className="home-copy home-section-intro">
            <h2 className="home-heading" id="home-paths-title">
              One platform, three ways to use PlayaOS.
            </h2>
            <p className="home-body">
              Run a camp of three hundred, pack for your first burn, or build your own portal from scratch —
              there&apos;s a door for you, and none of them costs anything.
            </p>
          </div>
          <div className="home-path-list">
            <article className="home-path">
              <h3>For camps</h3>
              <p>
                Your camp gets its own branded portal — roster, applications, dues, shelter, and shifts in one place, so
                the load stops landing on the same two leads every year. Set it up in an afternoon, invite your crew,
                and get your off-season back.
              </p>
              <Link className="home-text-link" href="/features">
                See what camps can run here <span aria-hidden="true">↗</span>
              </Link>
            </article>
            <article className="home-path">
              <h3>For burners</h3>
              <p>
                The packing list, marketplace, events, art, and camp directory are free for everyone. An AI beta brings
                those tools into ChatGPT, Claude, OpenClaw, and Hermes.
              </p>
              <Link className="home-text-link" href="#free-tools">
                Browse the free tools <span aria-hidden="true">↗</span>
              </Link>
            </article>
            <article className="home-path">
              <h3>For builders</h3>
              <p>
                Build your camp&apos;s site on your own domain with the typed API, SDKs, UI kit, and embeddable widgets.
                PlayaOS runs the servers and manages the database; point an AI coding agent at the docs and go.
              </p>
              <Link className="home-text-link" href="/developers">
                Start building <span aria-hidden="true">↗</span>
              </Link>
            </article>
          </div>
        </div>
      </section>

      <section id="free-tools" className="home-section home-tools" aria-labelledby="home-tools-title">
        <div className="home-shell home-split">
          <div className="home-copy home-section-intro">
            <h2 className="home-heading" id="home-tools-title">
              Free tools for everyone headed to the dust.
            </h2>
            <p className="home-body">
              You don&apos;t need to belong to a camp — or spend a dollar — to use any of these. A free account saves
              your packing progress and lets you post to the marketplace.
            </p>
            <Link className="home-text-link" href="/ai">
              Take them into your AI assistant <span aria-hidden="true">↗</span>
            </Link>
          </div>
          <div className="home-tool-list">
            {FREE_TOOLS.map((tool) => (
              <article className="home-tool-row" key={tool.href}>
                <Link href={tool.href}>
                  <span className="home-tool-title">{tool.title}</span>
                  <span className="home-tool-arrow" aria-hidden="true">
                    ↗
                  </span>
                </Link>
                <p className="home-tool-body">{tool.body}</p>
              </article>
            ))}
            <article className="home-tool-row home-tool-ai">
              <Link href="/ai">
                <span className="home-tool-title">AI beta</span>
                <span className="home-tool-arrow" aria-hidden="true">
                  ↗
                </span>
              </Link>
              <p className="home-tool-body">Search and manage these playa tools inside ChatGPT and Claude.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="home-section home-ai" aria-labelledby="home-ai-title">
        <div className="home-shell home-split home-ai-grid">
          <div className="home-copy home-section-intro">
            <h2 className="home-heading" id="home-ai-title">
              Take the playa into ChatGPT and Claude.
            </h2>
            <p className="home-body">
              PlayaOS speaks MCP — the open protocol AI assistants use to reach real tools. Connect once with a free
              account and your assistant can search events and art, manage your packing list tote by tote, and browse
              the marketplace, right in the conversation.
            </p>
            <div className="home-actions">
              <Link className="home-button home-button-primary" href="/ai">
                Join the AI beta
              </Link>
              <Link className="home-text-link" href="/agents">
                OpenClaw and Hermes setup <span aria-hidden="true">↗</span>
              </Link>
            </div>
            <p className="home-small-note">Free account, two-minute setup.</p>
          </div>
          <ul className="home-prompt-list" aria-label="Example prompts">
            {AI_PROMPTS.map((prompt) => (
              <li key={prompt}>{prompt}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="home-section home-gift" aria-labelledby="home-gift-title">
        <div className="home-shell home-split">
          <h2 className="home-gift-title" id="home-gift-title">
            Black Rock City runs on gifts.
          </h2>
          <div className="home-gift-copy">
            <p>
              The portal, the tools, the data, and the platform to build on — given freely. The hours you save go back
              into your camp and your art, not into admin or a subscription.
            </p>
            <a className="home-button home-button-primary" href={loginUrl}>
              Get your camp&apos;s free portal
            </a>
          </div>
        </div>
      </section>

      <section className="home-section home-closing" aria-labelledby="home-closing-title">
        <div className="home-shell home-split">
          <h2 className="home-heading" id="home-closing-title">
            Take what your camp needs.
          </h2>
          <div className="home-closing-copy">
            <p className="home-body">
              Run your camp, find your way around the playa, or build on the same infrastructure. PlayaOS is here for
              the whole community.
            </p>
            <div className="home-actions">
              <a className="home-button home-button-dark" href={loginUrl}>
                Get your camp&apos;s free portal
              </a>
              <Link className="home-text-link" href="/developers">
                Build with PlayaOS <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
