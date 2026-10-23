// app/member/directory/[id]/page.tsx
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { getMemberSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";

export const dynamic = "force-dynamic";

export default async function DirectoryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getMemberSession();
  if (!session) redirect(`/sign-in?return_to=${encodeURIComponent(`/member/directory/${id}`)}`);

  const member = await playaos.members.get(id).catch(() => null);
  if (!member || member.showSocialsInDirectory !== true) notFound();

  const displayName =
    member.name ?? [member.firstName, member.lastName].filter(Boolean).join(" ").trim();

  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <Link href="/member/directory" className="mb-4 inline-block text-sm text-base-content/50 hover:text-base-content">
        ← Back to directory
      </Link>

      {member.profilePhotoPath && ((member.profilePhotoPath.startsWith("/") && !member.profilePhotoPath.startsWith("//")) || member.profilePhotoPath.startsWith("https://")) && (
        <div className="avatar mb-4">
          <div className="w-24 rounded-full">
            <img src={member.profilePhotoPath} alt={displayName || "Member photo"} />
          </div>
        </div>
      )}

      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">
        {displayName || "—"}
      </h1>

      {member.playaName && (
        <p className="mt-1 text-base-content/60 text-lg">&ldquo;{member.playaName}&rdquo;</p>
      )}

      {member.bio && (
        <p className="mt-4 whitespace-pre-wrap text-base-content/80">{member.bio}</p>
      )}

      <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        {member.yearJoined && (
          <>
            <dt className="text-base-content/50">Camp member since</dt>
            <dd>{member.yearJoined}</dd>
          </>
        )}
        {member.socialMedia && Object.keys(member.socialMedia).length > 0 && (
          <>
            <dt className="text-base-content/50">Social</dt>
            <dd>
              {Object.entries(member.socialMedia as Record<string, unknown>).map(([platform, handle]) => (
                <div key={platform} className="text-base-content/70">
                  {platform}: {String(handle ?? "")}
                </div>
              ))}
            </dd>
          </>
        )}
      </dl>
    </section>
  );
}
