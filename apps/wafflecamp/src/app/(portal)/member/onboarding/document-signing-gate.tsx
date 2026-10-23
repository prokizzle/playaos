"use client";

import { useEffect, useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import { CheckCircle } from "lucide-react";

import { SignDialog } from "@/components/documents/sign-dialog";
import { classifyContent } from "@/lib/documents/classify-content";
import type { Result } from "@/lib/errors/result";

interface UnsignedDocument {
  id: string;
  name: string;
  description: string | null;
  html_content?: string | null;
  file_path?: string | null;
  external_url?: string | null;
}

interface DocumentSigningGateActions {
  sign: (documentId: string, signatureDataUrl: string, legalName: string) => Promise<Result<{ signatureId: string }>>;
  getDownloadUrl: (filePath: string) => Promise<Result<{ url: string }>>;
}

interface DocumentSigningGateProps {
  documents: UnsignedDocument[];
  actions: DocumentSigningGateActions;
  defaultLegalName?: string;
}

export function DocumentSigningGate({ documents, actions, defaultLegalName }: DocumentSigningGateProps) {
  const router = useRouter();
  const [signingDoc, setSigningDoc] = useState<UnsignedDocument | null>(null);
  const [signedIds, setSignedIds] = useState<Set<string>>(new Set());

  const unsignedCount = documents.filter((d) => !signedIds.has(d.id)).length;
  const [initialDocumentIds] = useState(() => documents.map((document) => document.id));
  const totalCount = new Set([...initialDocumentIds, ...documents.map((document) => document.id)]).size;

  useEffect(() => {
    if (documents.length > 0 && unsignedCount === 0) {
      router.refresh();
    }
  }, [documents.length, router, unsignedCount]);

  async function signDocument(documentId: string, signatureDataUrl: string, legalName: string) {
    const result = await actions.sign(documentId, signatureDataUrl, legalName);
    if (result.success) {
      setSignedIds((prev) => new Set([...prev, documentId]));
    }
    return result;
  }

  const signActions = { sign: signDocument };

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center">
          <div className="mb-4 flex justify-center">
            <Image
              src="/images/mascots/acid-cat-4.webp"
              alt=""
              width={796}
              height={1329}
              className="fade-in zoom-in-95 h-40 w-40 animate-in object-contain duration-500 sm:h-52 sm:w-52"
            />
          </div>
          <h1 className="font-bold text-2xl">Sign Required Documents</h1>
          <p className="mt-2 text-base-content/60">
            Please review and sign the following documents before accessing the portal.
          </p>
          <div className="mx-auto mt-3 w-full max-w-xs">
            <progress
              className="progress progress-primary w-full"
              value={totalCount - unsignedCount}
              max={totalCount}
              aria-label={`${totalCount - unsignedCount} of ${totalCount} documents signed`}
            />
            <p className="mt-1 text-center text-base-content/40 text-sm">
              {totalCount - unsignedCount} of {totalCount} signed
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {documents.map((doc) => {
            const isSigned = signedIds.has(doc.id);
            return (
              <div
                key={doc.id}
                className={`rounded-lg border p-4 ${isSigned ? "border-success/30 bg-success/5" : "border-base-300"}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <h3 className="font-medium">{doc.name}</h3>
                    {doc.description && <p className="mt-1 text-base-content/60 text-sm">{doc.description}</p>}
                  </div>
                  {isSigned ? (
                    <CheckCircle className="ml-4 h-6 w-6 shrink-0 text-success" />
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm ml-4 shrink-0"
                      onClick={() => setSigningDoc(doc)}
                    >
                      Sign
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {signingDoc && !signedIds.has(signingDoc.id) && (
          <SignDialog
            document={{
              id: signingDoc.id,
              name: signingDoc.name,
              description: signingDoc.description,
              content: classifyContent({
                html_content: signingDoc.html_content,
                file_path: signingDoc.file_path,
                external_url: signingDoc.external_url,
              }),
            }}
            open={!!signingDoc}
            onOpenChange={(open) => {
              if (!open) setSigningDoc(null);
            }}
            actions={signActions}
            getDownloadUrl={actions.getDownloadUrl}
            defaultLegalName={defaultLegalName}
          />
        )}
      </div>
    </div>
  );
}
