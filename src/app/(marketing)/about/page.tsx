import { MarketingCta } from "@/components/marketing/marketing-cta";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "About",
  "PlayaOS was built by camp organizers tired of running camp out of spreadsheets and group chats. Our mission: make the off-playa logistics disappear so leads can focus on the camp.",
);

const VALUES = [
  {
    title: "Camp comes first",
    body: "Every feature starts with one question: does this make life easier for the leads holding a camp together?",
  },
  {
    title: "Radically simple",
    body: "Running a camp is already complicated. The software should take weight off your plate, not add a new chore.",
  },
  {
    title: "Leave no trace",
    body: "Clear pricing, honest data practices, and no dark patterns. We treat your camp's data the way you treat the playa.",
  },
  {
    title: "Everyone's first burn counts",
    body: "Three people or three hundred, first-time lead or ten-year veteran, PlayaOS should fit your camp without a manual.",
  },
] as const;

export default function AboutPage() {
  const appUrl = getMarketingAppUrl();

  return (
    <>
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <h1 className="playa-display font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            Built by burners tired of running camp out of a Google Drive folder
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-[var(--playa-alkali)]/75 text-lg leading-relaxed">
            We have run camps ourselves. PlayaOS grew out of the same frustration every lead knows: managing a whole
            community through spreadsheets, Venmo requests, and a group chat nobody can keep up with.
          </p>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl space-y-12">
          <div>
            <h2 className="playa-display font-semibold text-2xl text-[var(--playa-night)] sm:text-3xl">Our story</h2>
            <div className="mt-4 space-y-4 text-[var(--playa-night)]/75 leading-relaxed">
              <p>
                Running a theme camp is a labor of love. Behind the art, the sound, and the late-night gifting is a
                mountain of logistics: who is coming, where they are sleeping, when they are on shift, and whether they
                have paid their dues.
              </p>
              <p>
                Most camps hold all of that together with Google Sheets, Venmo, group chats, and good intentions. It
                works right up until it does not. Things slip, people fall through the cracks, and the same handful of
                leads burn out doing the invisible work.
              </p>
              <p>
                PlayaOS replaces that patchwork with one place to run the camp. We handle the off-playa logistics so
                leads can spend their energy on the part that matters: building something worth showing up for.
              </p>
            </div>
          </div>

          <div>
            <h2 className="playa-display font-semibold text-2xl text-[var(--playa-night)] sm:text-3xl">Our mission</h2>
            <div className="mt-4 space-y-4 text-[var(--playa-night)]/75 leading-relaxed">
              <p>
                Every camp deserves good tools, whether it is ten people or three hundred. PlayaOS is free for small
                camps and fairly priced as you grow. Dues split the real cost of shared infrastructure, and our pricing
                works the same way: it keeps the tool running, nothing more.
              </p>
              <p>
                Black Rock City is a decommodified zone, and we respect that. PlayaOS is a default-world tool for the
                work that happens before and after the event, so the time you save goes back into the gift.
              </p>
            </div>
          </div>

          <div>
            <h2 className="playa-display font-semibold text-2xl text-[var(--playa-night)] sm:text-3xl">
              What we believe
            </h2>
            <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
              {VALUES.map((value) => (
                <div key={value.title} className="playa-card-sand rounded-xl p-6">
                  <h3 className="font-semibold text-[var(--playa-night)] text-lg">{value.title}</h3>
                  <p className="mt-2 text-[var(--playa-night)]/70 text-sm leading-relaxed">{value.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <MarketingCta appUrl={appUrl} />
    </>
  );
}
