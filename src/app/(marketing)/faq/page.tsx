import Link from "next/link";

import { MarketingCta } from "@/components/marketing/marketing-cta";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "PlayaOS FAQ: Camp Features, Pricing, and Payments",
  "Answers about PlayaOS camp management features, free pricing, Givebutter dues, crew expense splitting, AI tools, and custom camp websites.",
);

const FAQS = [
  {
    question: "What is PlayaOS?",
    answer:
      "PlayaOS is free camp management software for Burning Man theme camps. Each camp gets a branded portal for its members and leads, with tools for applications, rosters, dues, shelters, shifts, and kitchen operations. Individual burners also get free packing, discovery, and marketplace tools.",
  },
  {
    question: "Which camp-management features are included?",
    answer:
      "The camp portal covers custom applications and onboarding, member profiles and rosters, online dues, shelter and site planning, shifts and check-ins, kitchen meal planning, camp tasks, meetings and RSVPs, bike fleet tracking, packing lists, and member notifications. The full inventory is on the Features page.",
  },
  {
    question: "Is PlayaOS free for camps of any size?",
    answer:
      "Yes. Every camp feature is included at no cost, with no member cap, per-person charge, or paid tier. A small camp can use the same portal as a larger one.",
  },
  {
    question: "Can we collect camp dues online?",
    answer:
      "Yes. Camps can configure dues tiers, discounts, early-bird pricing, and scholarships, then collect payments online through Givebutter and track payment status in PlayaOS. Givebutter processes the payment.",
  },
  {
    question: "Does PlayaOS split shared expenses between friends?",
    answer:
      "No. PlayaOS manages camp dues and their payment status; it does not calculate personal balances or track Venmo or Zelle repayments between friends. Groups that need peer-to-peer expense splitting should keep using a separate tool for that.",
  },
  {
    question: "Does PlayaOS include group chat or Kanban boards?",
    answer:
      "PlayaOS is built around camp operations: shifts, tasks, meetings, member records, and camp updates. It does not include general-purpose group chat or a Kanban board, so camps can keep the chat and board tools their members already use.",
  },
  {
    question: "Can we plan a camp site, shifts, and meals?",
    answer:
      "Yes. Camp leads can map a footprint, assign shelters, track capacity and RV power, schedule shifts, monitor coverage and attendance, plan meals around dietary needs, and prepare kitchen shopping lists and briefings.",
  },
  {
    question: "What can an individual burner use without a camp portal?",
    answer:
      "The public packing list, marketplace, Burning Man events, art listings, and camp directory are free to use. A camp membership is not required to browse those tools.",
  },
  {
    question: "Can PlayaOS work with our existing camp website?",
    answer:
      "Yes. A camp can use its branded PlayaOS portal on a custom domain, or keep its existing website and connect camp features through the REST API, SDK, and embeddable components.",
  },
  {
    question: "Can I connect an AI assistant to PlayaOS?",
    answer:
      "Yes. Supported assistants can connect over MCP to search Burning Man information, use packing tools, and reach camp data allowed by the member's account. PlayaOS does not give an assistant broader access than that account has.",
  },
] as const;

export default function FaqPage() {
  return (
    <>
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">
            Straight answers for camp leads
          </p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            PlayaOS FAQ
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg leading-relaxed">
            What the camp portal covers, how payments work, which tools are free for burners, and where PlayaOS fits
            alongside your camp&apos;s other tools.
          </p>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-16 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl space-y-10">
          {FAQS.map((faq) => (
            <article key={faq.question} className="border-[var(--playa-night)]/15 border-b pb-8 last:border-0">
              <h2 className="playa-display font-semibold text-[var(--playa-night)] text-xl sm:text-2xl">
                {faq.question}
              </h2>
              <p className="mt-3 text-[var(--playa-night)]/75 leading-relaxed">{faq.answer}</p>
            </article>
          ))}

          <nav aria-label="More about PlayaOS" className="flex flex-wrap gap-x-6 gap-y-3 pt-2 text-sm">
            <Link
              href="/features"
              className="font-semibold text-[var(--playa-burnt-text)] underline underline-offset-4"
            >
              Full feature list
            </Link>
            <Link href="/pricing" className="font-semibold text-[var(--playa-burnt-text)] underline underline-offset-4">
              Pricing details
            </Link>
            <Link href="/ai" className="font-semibold text-[var(--playa-burnt-text)] underline underline-offset-4">
              AI assistant setup
            </Link>
            <Link
              href="/developers"
              className="font-semibold text-[var(--playa-burnt-text)] underline underline-offset-4"
            >
              Developer tools
            </Link>
          </nav>
        </div>
      </section>

      <MarketingCta />
    </>
  );
}
