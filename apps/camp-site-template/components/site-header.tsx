import Link from "next/link";

const NAV = [
  { href: "/events", label: "Events" },
  { href: "/apply", label: "Apply" },
  { href: "/member", label: "Members" },
] as const;

export function SiteHeader({ campName }: { campName: string }) {
  return (
    <header className="border-base-300/70 border-b bg-base-100/80 backdrop-blur">
      <nav aria-label="Main navigation" className="mx-auto flex max-w-5xl items-center gap-6 px-5 py-4">
        <Link href="/" className="flex items-center gap-2 font-display text-xl font-semibold">
          {/* biome-ignore lint/performance/noImgElement: a static SVG mark needs no image optimisation */}
          <img src="/mark.svg" alt="" width={28} height={28} />
          {campName}
        </Link>
        <ul className="ml-auto flex items-center gap-1 text-sm">
          {NAV.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="rounded-field px-3 py-2 transition-colors hover:bg-base-200 focus-visible:outline-2 focus-visible:outline-primary"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
