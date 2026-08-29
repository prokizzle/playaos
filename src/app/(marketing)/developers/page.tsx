import { CopyButton } from "@/components/marketing/copy-button";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Build your own camp portal",
  "The third PlayaOS gift: a typed REST API, SDKs, UI kit, and embeddable widgets for building a custom camp portal on your own domain — while PlayaOS runs the servers and manages the database. Free, with a kickoff prompt for AI coding agents.",
);

const DOCS_URL = "https://docs.playaos.app";
const APP_URL = "https://app.playaos.app";

const AGENT_PROMPT = `I'm building a custom web portal for my Burning Man theme camp on top of PlayaOS.
PlayaOS hosts the REST API, database, and auth — I only build and deploy the frontend.

Before writing code, read these docs:
- https://docs.playaos.app/introduction              REST API overview (base URL https://api.playaos.app/api/v1)
- https://docs.playaos.app/external-camps/quickstart Running a camp site on your own domain
- https://docs.playaos.app/authentication            API keys and scopes

Scaffold a Next.js app that uses:
- @playaos/api-client  — typed REST client (server-side, authenticated with PLAYAOS_API_KEY)
- @playaos/sdk + @playaos/react — Provider, auth-exchange routes, and data hooks
- @playaos/ui-kit      — ready-made PlayaOS components (optional; we may bring our own design)

I'll supply the env vars from the PlayaOS platform console (Developer -> API Keys and
Developer -> SDK setup). Keep PLAYAOS_API_KEY and PLAYAOS_CLIENT_SECRET server-side only.

Start with three pages: a public camp page with the embedded application form,
a members' dues status page, and the shift schedule.`;

const STACK = [
  {
    title: "Typed REST API",
    body: "Members, applications, dues, shifts, and org config over REST at api.playaos.app/api/v1, with an OpenAPI spec and per-camp keys scoped to exactly what your integration needs.",
    icon: "M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
  },
  {
    title: "SDKs and hooks",
    body: "npm install @playaos/api-client for the typed client, @playaos/react for data hooks, and @playaos/sdk for the Provider, auth exchange, and drop-in components on your own Next.js site.",
    icon: "M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4",
  },
  {
    title: "UI kit",
    body: "@playaos/ui-kit ships the same components the hosted portal is built from — themed, accessible, precompiled CSS. Use them wholesale or bring your own design.",
    icon: "M4 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1v-4zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z",
  },
  {
    title: "Embed widgets",
    body: "No framework at all? @playaos/embed-sdk gives you web components — dues, directory, and the application form — from a single script tag on any HTML page or CMS.",
    icon: "M4 6h16M4 10h16M4 14h10M4 18h6",
  },
  {
    title: "Hosted infrastructure",
    body: "We run the API, manage the database, and host authentication at auth.playaos.app. You deploy a frontend; the data layer, backups, and multi-tenant security are our problem.",
    icon: "M5 12H3l9-9 9 9h-2M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7",
  },
  {
    title: "Same data, both doors",
    body: "A custom site doesn't fork your camp off the platform. Applications, dues, and shifts flow into the same org — admins can keep using the hosted portal alongside whatever you build.",
    icon: "M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4",
  },
] as const;

export default function DevelopersPage() {
  return (
    <>
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">For builders</p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            Bring your own portal
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg leading-relaxed">
            The third gift is the platform itself. Build — or vibe-code — a portal that's exactly your camp, on your own
            domain, with our typed API, SDKs, UI kit, and embeddable widgets. We absorb the infrastructure and manage
            the database; you never touch a server. Free, like everything else here.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <a
              href="#prompt"
              className="inline-flex w-full items-center justify-center rounded-full bg-[var(--playa-ember)] px-8 py-3.5 font-semibold text-[var(--playa-night)] shadow-lg transition hover:bg-[var(--playa-glow)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2 sm:w-auto"
            >
              Get the kickoff prompt
            </a>
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center rounded-full border border-[var(--playa-alkali)]/40 px-8 py-3.5 font-semibold text-[var(--playa-alkali)] transition hover:border-[var(--playa-alkali)]/70 hover:bg-[var(--playa-alkali)]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-alkali)] focus-visible:outline-offset-2 sm:w-auto"
            >
              Read the docs
            </a>
          </div>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="playa-display font-semibold text-3xl text-[var(--playa-night)] sm:text-4xl">
              What's in the box
            </h2>
            <p className="mt-4 text-[var(--playa-night)]/70 text-lg">
              Everything the hosted portal runs on, opened up for your own build.
            </p>
          </div>
          <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {STACK.map((item) => (
              <div key={item.title} className="playa-card-sand rounded-2xl p-6">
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
                    <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                  </svg>
                </div>
                <h3 className="mt-4 font-semibold text-[var(--playa-night)] text-lg">{item.title}</h3>
                <p className="mt-2 text-[var(--playa-night)]/70 text-sm leading-relaxed">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="prompt" className="playa-band-night px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">Vibe-code it</p>
            <h2 className="playa-display mt-3 font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
              Start with a prompt, not a boilerplate
            </h2>
            <p className="mt-4 text-[var(--playa-alkali)]/75 text-lg">
              Paste this into Claude Code, Cursor, or any AI coding agent. It points the agent at our docs and SDKs so
              it can start building your camp's portal on the platform right away.
            </p>
          </div>

          <div className="playa-card-glass mt-10 rounded-2xl p-6">
            <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-[var(--playa-night-deep)] p-5 text-[var(--playa-alkali)]/85 text-xs leading-relaxed sm:text-sm">
              <code>{AGENT_PROMPT}</code>
            </pre>
            <div className="mt-4 flex justify-end">
              <CopyButton text={AGENT_PROMPT} />
            </div>
          </div>

          <ol className="mt-14 space-y-6">
            <li className="playa-card-glass rounded-2xl p-6">
              <h3 className="font-semibold text-[var(--playa-alkali)] text-lg">
                <span className="mr-3 text-[var(--playa-ember)]">1.</span>Create your camp and keys
              </h3>
              <p className="mt-2 text-[var(--playa-alkali)]/70 text-sm leading-relaxed">
                Sign up free, create your camp, and open the platform console at{" "}
                <a
                  href={APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[var(--playa-ember)] underline-offset-2 hover:underline"
                >
                  app.playaos.app
                </a>
                . Under <span className="text-[var(--playa-alkali)]/90">Developer &rarr; API Keys</span> and{" "}
                <span className="text-[var(--playa-alkali)]/90">Developer &rarr; SDK setup</span> you'll find the API
                key, client ID, and secret your build needs.
              </p>
            </li>
            <li className="playa-card-glass rounded-2xl p-6">
              <h3 className="font-semibold text-[var(--playa-alkali)] text-lg">
                <span className="mr-3 text-[var(--playa-ember)]">2.</span>Hand your agent the prompt and the keys
              </h3>
              <p className="mt-2 text-[var(--playa-alkali)]/70 text-sm leading-relaxed">
                The docs are written for agents as much as for people. Keep the API key and client secret server-side —
                the quickstart shows the auth-exchange routes that make that easy.
              </p>
            </li>
            <li className="playa-card-glass rounded-2xl p-6">
              <h3 className="font-semibold text-[var(--playa-alkali)] text-lg">
                <span className="mr-3 text-[var(--playa-ember)]">3.</span>Ship it on your own domain
              </h3>
              <p className="mt-2 text-[var(--playa-alkali)]/70 text-sm leading-relaxed">
                Deploy the frontend wherever you like. Applications, dues, and shifts flow into your camp's org either
                way, so the hosted portal keeps working alongside your custom one — switch between them whenever you
                want.
              </p>
            </li>
          </ol>
        </div>
      </section>

      <MarketingCta />
    </>
  );
}
