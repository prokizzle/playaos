import { MarketingCta } from "@/components/marketing/marketing-cta";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "About - PlayaOS",
  "PlayaOS was built by camp organizers, for camp organizers. Learn about our mission to simplify camp management.",
);

export default function AboutPage() {
  const appUrl = getMarketingAppUrl();

  return (
    <>
      <section className="px-4 py-20 lg:px-8">
        <div className="mx-auto max-w-3xl">
          <div className="mb-16 text-center">
            <h1 className="font-bold text-4xl sm:text-5xl">
              Built by organizers,
              <br />
              for organizers
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-base-content/70 text-lg">
              We know what it takes to run a camp because we have done it ourselves. PlayaOS was born from the
              frustration of managing spreadsheets, group chats, and disconnected tools.
            </p>
          </div>

          <div className="prose prose-lg mx-auto max-w-none">
            <h2>Our Story</h2>
            <p>
              Running a camp is a labor of love. But behind the art, the music, and the community is a mountain of
              logistics: who is coming, where they are sleeping, when they are working, and whether they have paid their
              dues.
            </p>
            <p>
              Most camps manage this with a patchwork of Google Sheets, Venmo requests, WhatsApp groups, and good
              intentions. It works until it does not. Things get missed, people fall through the cracks, and organizers
              burn out.
            </p>
            <p>
              PlayaOS replaces that patchwork with a single, purpose-built platform. We handle the operational
              complexity so camp leads can focus on what actually matters: building an incredible experience for their
              community.
            </p>

            <h2>Our Mission</h2>
            <p>
              We believe every camp deserves professional-grade tools, regardless of size or budget. That is why PlayaOS
              is free for small camps and affordably priced for larger ones. Our goal is to make camp management so
              effortless that organizers can spend less time on logistics and more time on community.
            </p>

            <h2>What We Believe In</h2>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div className="rounded-xl bg-base-200/50 p-6">
              <h3 className="font-bold text-lg">Community First</h3>
              <p className="mt-2 text-base-content/70 text-sm">
                Every feature we build starts with one question: does this help camp organizers serve their community
                better?
              </p>
            </div>
            <div className="rounded-xl bg-base-200/50 p-6">
              <h3 className="font-bold text-lg">Radical Simplicity</h3>
              <p className="mt-2 text-base-content/70 text-sm">
                Camp management is complex enough. Our tools should make things simpler, not add another layer of
                complexity.
              </p>
            </div>
            <div className="rounded-xl bg-base-200/50 p-6">
              <h3 className="font-bold text-lg">Transparency</h3>
              <p className="mt-2 text-base-content/70 text-sm">
                Open pricing, clear data practices, and honest communication. No surprises, no hidden fees.
              </p>
            </div>
            <div className="rounded-xl bg-base-200/50 p-6">
              <h3 className="font-bold text-lg">Inclusion</h3>
              <p className="mt-2 text-base-content/70 text-sm">
                Camps come in all shapes and sizes. PlayaOS is designed to be flexible enough for any camp, any
                community, any event.
              </p>
            </div>
          </div>
        </div>
      </section>

      <MarketingCta appUrl={appUrl} />
    </>
  );
}
