import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DirectoryProfileCard } from "@playaos/ui-kit";
import { getMemberSession } from "@/lib/playaos/session";
import { directoryCardProps, readMemberDirectoryProfile } from "@/lib/playaos/member-directory";

export const dynamic = "force-dynamic";

export default async function DirectoryDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getMemberSession();
  if (!ctx) redirect(`/sign-in?return_to=${encodeURIComponent(`/member/directory/${id}`)}`);
  const member = await readMemberDirectoryProfile(ctx, id);
  if (!member) notFound();
  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <Link href="/member/directory" className="mb-4 inline-block text-sm text-base-content/50 hover:text-base-content">
        ← Back to directory
      </Link>
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">Member profile</h1>
      <DirectoryProfileCard {...directoryCardProps(member)} />
    </section>
  );
}
