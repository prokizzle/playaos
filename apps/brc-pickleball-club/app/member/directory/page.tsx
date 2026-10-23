// app/member/directory/page.tsx
import Link from "next/link";
import { redirect } from "next/navigation";

import { getMemberSession } from "@/lib/playaos/session";
import { listMembers } from "@/lib/playaos/members";

export const dynamic = "force-dynamic";

export default async function DirectoryPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/directory");

  const members = await listMembers();
  const visible = members.filter((m) => m.showSocialsInDirectory === true);

  return (
    <section className="mx-auto max-w-3xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">
        Camp Directory
      </h1>
      <p className="mt-2 text-base-content/60 text-sm">
        Members who&apos;ve opted into the directory.
      </p>

      {visible.length === 0 ? (
        <p className="mt-6 text-base-content/60">No directory profiles yet.</p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {visible.map((m) => {
            const displayName =
              m.name ?? [m.firstName, m.lastName].filter(Boolean).join(" ").trim();

            return (
              <Link
                key={m.id}
                href={`/member/directory/${m.id}`}
                className="card border border-base-300 bg-base-100 hover:border-base-content/30 transition-colors focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <div className="card-body">
                  {m.profilePhotoPath && ((m.profilePhotoPath.startsWith("/") && !m.profilePhotoPath.startsWith("//")) || m.profilePhotoPath.startsWith("https://")) && (
                    <div className="avatar">
                      <div className="w-16 rounded-full">
                        <img src={m.profilePhotoPath} alt={displayName || "Member photo"} />
                      </div>
                    </div>
                  )}
                  <h2 className="card-title text-base">
                    <span className="hover:underline">{displayName || "—"}</span>
                    {m.playaName && (
                      <span className="font-normal text-base-content/60 text-sm">
                        &ldquo;{m.playaName}&rdquo;
                      </span>
                    )}
                  </h2>
                  {m.bio && (
                    <p className="text-sm text-base-content/70 whitespace-pre-wrap">
                      {m.bio}
                    </p>
                  )}
                  <div className="text-xs text-base-content/50 space-y-0.5">
                    {m.yearJoined && <p>Camp member since {m.yearJoined}</p>}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
