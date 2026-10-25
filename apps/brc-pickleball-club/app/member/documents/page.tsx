import Link from "next/link";
import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/playaos/session";
import { loadDocuments } from "./actions";
import { MemberDocuments } from "./_components/MemberDocuments";

export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
  if (!(await getMemberSession())) redirect("/sign-in?return_to=/member/documents");
  const result = await loadDocuments();
  return (
    <section className="mx-auto max-w-4xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight sm:text-4xl">Documents</h1>
      <p className="mt-2 text-sm text-base-content/60">Review camp agreements, resources and your signed copies.</p>
      <Link href="/member/waivers" className="link mt-2 inline-block text-sm">
        Waivers
      </Link>
      <div className="mt-6">
        {result.success ? (
          <MemberDocuments page={result.data} />
        ) : (
          <div role="alert">
            <p>{result.error}</p>
            <Link href="/member/documents" className="btn btn-outline btn-sm mt-3">
              Retry documents
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
