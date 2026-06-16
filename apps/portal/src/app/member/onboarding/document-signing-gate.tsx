"use client";

import { useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import type { WaiverVars } from "@playa-os/portal-data/waivers/interpolate";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { Button } from "@playaos/ui-kit";
import { CheckCircle } from "lucide-react";

import { SignDocumentDialog, type SignDocumentDialogActions } from "@/components/documents/sign-document-dialog";

interface UnsignedDocument {
  id: string;
  name: string;
  description: string | null;
  content?: WaiverContent | null;
  requires_esignature?: boolean;
}

interface DocumentSigningGateProps {
  documents: UnsignedDocument[];
  signerName: string;
  vars?: WaiverVars;
  actions: SignDocumentDialogActions;
  logoSrc?: string;
}

export function DocumentSigningGate({ documents, signerName, vars, actions, logoSrc }: DocumentSigningGateProps) {
  const router = useRouter();
  const [signingDoc, setSigningDoc] = useState<UnsignedDocument | null>(null);
  const [signedIds, setSignedIds] = useState<Set<string>>(new Set());

  const unsignedCount = documents.filter((d) => !signedIds.has(d.id)).length;
  const totalCount = documents.length;

  const wrappedActions: SignDocumentDialogActions = {
    sign: async (documentId, signatureData) => {
      const result = await actions.sign(documentId, signatureData);
      if (result.success) {
        setSignedIds((prev) => new Set([...prev, documentId]));
        // If all documents are now signed, refresh to clear the gate
        if (unsignedCount <= 1) {
          router.refresh();
        }
      }
      return result;
    },
  };

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center">
          <div className="mb-4 flex justify-center">
            <Image
              src={logoSrc ?? "/logo-nav.png"}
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
          <p className="mt-1 text-base-content/40 text-sm">
            {totalCount - unsignedCount} of {totalCount} signed
          </p>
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
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      className="ml-4 shrink-0"
                      onClick={() => setSigningDoc(doc)}
                    >
                      Sign
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {signingDoc && (
          <SignDocumentDialog
            document={signingDoc}
            signerName={signerName}
            vars={vars}
            open={!!signingDoc}
            onOpenChange={(open) => {
              if (!open) setSigningDoc(null);
            }}
            actions={wrappedActions}
          />
        )}
      </div>
    </div>
  );
}
