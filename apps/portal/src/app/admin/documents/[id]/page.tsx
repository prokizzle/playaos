import { notFound } from "next/navigation";

import { Button, Card } from "@playaos/ui-kit";
import { ArrowLeft } from "lucide-react";

import { requireEventFeature } from "@/lib/event-features";

import { getDocumentById, updateDocument } from "../actions";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function DocumentDetailPage({ params }: PageProps) {
  await requireEventFeature("DocumentManagement", "admin");
  const { id } = await params;
  const result = await getDocumentById(id);

  if (!result.success || !result.data?.document) {
    notFound();
  }

  const { document } = result.data;

  const updateAction = updateDocument.bind(null, id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Button asChild variant="ghost" size="sm">
          <a href="/admin/documents">
            <ArrowLeft className="h-4 w-4" />
            Back to Documents
          </a>
        </Button>
      </div>

      <h1 className="font-bold text-2xl">Edit Document</h1>

      <Card className="max-w-2xl">
        <DocumentEditForm document={document} updateAction={updateAction} />
      </Card>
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
        <input
          id="document-name"
          name="name"
          type="text"
          className="input input-bordered w-full bg-base-200"
          defaultValue={document.name}
          required
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Description</legend>
        <textarea
          id="document-description"
          name="description"
          className="textarea textarea-bordered w-full bg-base-200"
          rows={3}
          defaultValue={document.description || ""}
          placeholder="Optional description..."
        />
      </fieldset>

      <div className="flex flex-col gap-2 border-base-300 border-t pt-4 sm:flex-row">
        <Button variant="primary" className="w-full sm:w-auto" type="submit">
          Save Changes
        </Button>
        <Button asChild variant="ghost" className="w-full sm:w-auto">
          <a href="/admin/documents">Cancel</a>
        </Button>
      </div>
    </form>
  );
}
