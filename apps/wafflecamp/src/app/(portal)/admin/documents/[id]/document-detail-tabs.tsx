"use client";

import { useState } from "react";

import type { Result } from "@/lib/errors/result";
import { cn } from "@/lib/utils";
import type { ContractSection, DocumentRow, LetterheadConfig } from "@/types/documents";

import { DetailsTab } from "./details-tab";
import { EditorTab } from "./editor-tab";
import { SignaturesTab } from "./signatures-tab";

type Tab = "details" | "editor" | "signatures";

export interface SignatureForTab {
  readonly id: string;
  readonly memberName: string;
  readonly memberEmail: string;
  readonly signedAt: string;
  readonly signedPdfPath: string | null;
  readonly signatureImagePath: string | null;
  readonly legalName: string | null;
}

export interface PendingMember {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export interface DocumentDetailActions {
  updateMetadata: (data: {
    name: string;
    description: string | null;
    document_type: string;
    deadline: string | null;
    isActive: boolean;
  }) => Promise<Result<void>>;
  saveSections: (
    sections: { id?: string; title: string; bodyHtml: string; sortOrder: number }[],
  ) => Promise<Result<void>>;
  getRenderedContract: () => Promise<Result<string>>;
  deleteDocument: () => Promise<Result<void>>;
  deleteSignature: (signatureId: string) => Promise<Result<void>>;
  getSignatureDownloadUrl: (signatureId: string) => Promise<Result<string>>;
}

interface DocumentDetailTabsProps {
  readonly document: DocumentRow;
  readonly sections: ContractSection[];
  readonly template: LetterheadConfig;
  readonly signedCount: number;
  readonly totalMembers: number;
  readonly signatures: SignatureForTab[];
  readonly pendingMembers: PendingMember[];
  readonly actions: DocumentDetailActions;
}

export function DocumentDetailTabs({
  document,
  sections,
  template,
  signedCount,
  totalMembers,
  signatures,
  pendingMembers,
  actions,
}: DocumentDetailTabsProps) {
  const hasEditorContent = Boolean(document.html_content) || sections.length > 0;

  const [activeTab, setActiveTab] = useState<Tab>("details");

  return (
    <div>
      <div role="tablist" className="tabs tabs-bordered tabs-sm sm:tabs-md">
        <button
          type="button"
          role="tab"
          aria-controls="tabpanel-details"
          aria-selected={activeTab === "details"}
          className={cn("tab", activeTab === "details" && "tab-active")}
          onClick={() => setActiveTab("details")}
        >
          Details
        </button>

        {hasEditorContent && (
          <button
            type="button"
            role="tab"
            aria-controls="tabpanel-editor"
            aria-selected={activeTab === "editor"}
            className={cn("tab", activeTab === "editor" && "tab-active")}
            onClick={() => setActiveTab("editor")}
          >
            Contract Editor
          </button>
        )}

        <button
          type="button"
          role="tab"
          aria-controls="tabpanel-signatures"
          aria-selected={activeTab === "signatures"}
          className={cn("tab", activeTab === "signatures" && "tab-active")}
          onClick={() => setActiveTab("signatures")}
        >
          Signatures
          {document.document_type === "required" && (
            <span className="badge badge-ghost badge-sm ml-2">
              {signedCount}/{totalMembers}
            </span>
          )}
        </button>
      </div>

      <div className="mt-4" id={`tabpanel-${activeTab}`} role="tabpanel">
        {activeTab === "details" && (
          <DetailsTab
            document={document}
            actions={{
              updateMetadata: actions.updateMetadata,
              deleteDocument: actions.deleteDocument,
            }}
          />
        )}

        {activeTab === "editor" && hasEditorContent && (
          <EditorTab
            document={document}
            sections={sections}
            template={template}
            actions={{
              saveSections: actions.saveSections,
              getRenderedContract: actions.getRenderedContract,
            }}
          />
        )}

        {activeTab === "signatures" && (
          <SignaturesTab
            documentName={document.name}
            signedCount={signedCount}
            totalMembers={totalMembers}
            signatures={signatures}
            pendingMembers={pendingMembers}
            actions={{
              deleteSignature: actions.deleteSignature,
              getSignatureDownloadUrl: actions.getSignatureDownloadUrl,
            }}
          />
        )}
      </div>
    </div>
  );
}
