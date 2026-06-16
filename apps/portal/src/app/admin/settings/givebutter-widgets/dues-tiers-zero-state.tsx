import Link from "next/link";

export function DuesTiersZeroState() {
  return (
    <div className="rounded-lg border border-base-300 border-dashed p-4 text-sm">
      <p className="text-base-content/60">No dues tiers are configured for this camp yet.</p>
      <Link href="/admin/settings/fees" className="link link-primary mt-2 inline-block">
        Set up dues tiers first &rarr;
      </Link>
    </div>
  );
}
