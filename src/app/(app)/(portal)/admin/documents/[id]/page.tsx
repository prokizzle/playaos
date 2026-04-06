import { notFound } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { SectionCard } from "@/components/ui/section-card";

import { getDocumentById, updateDocument } from "../actions";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function DocumentDetailPage({ params }: PageProps) {
  const { id } = await params;
  const result = await getDocumentById(id);

  if (!result.success || !result.data?.document) {
    notFound();
  }

  const { document } = result.data;

  const updateAction = updateDocument.bind(null, id);

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center gap-4">
        <a href="/admin/documents" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" />
          Back to Documents
        </a>
      </div>

      <h1 className="font-bold text-2xl">Edit Document</h1>

      <SectionCard className="max-w-2xl">
        <DocumentEditForm document={document} updateAction={updateAction} />
      </SectionCard>
    </div>
  );
}

interface DocumentEditFormProps {
  document: {
    id: string;
    name: string;
    description: string | null;
    documentType: string;
    deadline: string | null;
    isActive: boolean | null;
    filePath: string | null;
    requiresEsignature: boolean | null;
  };
  updateAction: (data: { name: string; description: string | null }) => Promise<{ error?: string; success?: boolean }>;
}

async function DocumentEditForm({ document, updateAction }: DocumentEditFormProps) {
  async function wrapper(formData: FormData) {
    "use server";
    const name = formData.get("name") as string;
    const description = (formData.get("description") as string) || null;
    await updateAction({ name, description });
  }

  return (
    <form action={wrapper} className="space-y-4">
      <fieldset className="fieldset">
        <legend className="fieldset-legend">Document Name</legend>
        <input name="name" type="text" className="input input-bordered w-full" defaultValue={document.name} required />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Description</legend>
        <textarea
          name="description"
          className="textarea textarea-bordered w-full"
          rows={3}
          defaultValue={document.description || ""}
          placeholder="Optional description..."
        />
      </fieldset>

      <div className="flex gap-2 border-base-300 border-t pt-4">
        <button type="submit" className="btn btn-primary">
          Save Changes
        </button>
        <a href="/admin/documents" className="btn btn-ghost">
          Cancel
        </a>
      </div>
    </form>
  );
}
