import { marketingMetadata } from "@/lib/marketing/metadata";
import { fetchPublicPackingList } from "@/lib/marketing/packing";

export const metadata = marketingMetadata(
  "Packing List",
  "The canonical Burning Man packing list — everything to bring for a week on the playa, organized by category.",
);

// Live upstream data — never statically cached.
export const dynamic = "force-dynamic";

export default async function PackingPage() {
  const categories = await fetchPublicPackingList();

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 lg:px-8">
      <h1 className="font-semibold text-3xl sm:text-4xl">Packing List</h1>
      <p className="mt-3 max-w-2xl text-base-content/70">
        Everything to bring for a week on the playa — the canonical Burning Man packing list, free to use.
      </p>

      {categories.length === 0 ? (
        <p className="mt-12 text-base-content/60">The packing list isn't available right now — check back soon.</p>
      ) : (
        <div className="mt-10 space-y-8">
          {categories.map((category) => (
            <section key={category.name}>
              <h2 className="border-base-300 border-b pb-2 font-semibold text-xl">{category.name}</h2>
              <ul className="mt-3 space-y-2">
                {category.items.map((item) => (
                  <li key={item.name} className="flex flex-col">
                    <span>{item.name}</span>
                    {item.notes && <span className="text-base-content/60 text-sm">{item.notes}</span>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
