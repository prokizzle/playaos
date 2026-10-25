import Link from "next/link";
import { redirect } from "next/navigation";
import { DirectoryProfileCard } from "@playaos/ui-kit";
import { getMemberSession } from "@/lib/playaos/session";
import { directoryCardProps, readMemberDirectory } from "@/lib/playaos/member-directory";

export const dynamic = "force-dynamic";

export default async function DirectoryPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/directory");
  const members = await readMemberDirectory(ctx);
  return (
    <section className="mx-auto max-w-3xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">Camp Directory</h1>
      <p className="mt-2 text-base-content/60 text-sm">Camp member profiles. Social links appear only when shared.</p>
      {members.length === 0 ? (
        <p className="mt-6 text-base-content/60">No directory profiles yet.</p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {members.map((member) => (
            <div key={member.id}>
              <DirectoryProfileCard {...directoryCardProps(member)} />
              <Link
                href={`/member/directory/${encodeURIComponent(member.id)}`}
                className="mt-2 inline-block text-sm underline"
              >
                View {member.name || "member"}&apos;s profile
              </Link>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
