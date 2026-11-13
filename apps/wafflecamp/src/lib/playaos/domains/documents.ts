import {
  type AdminCampDocument,
  type AdminDocumentSignature,
  ApiClientError,
  type PlayaOSClient,
} from "@playaos/api-client";

import { ActionError } from "@/lib/errors/errors";
import { createServiceClient } from "@/lib/supabase/server";
import type { DocumentRow } from "@/types/documents";

import { type PlayaosBackend, resolveBackend } from "../flag";

export interface DocumentSummaryRow {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  is_active: boolean;
  file_path: string | null;
  html_content: string | null;
  signed_count: number;
  total_members: number;
}

export interface DocumentSignatureRow {
  id: string;
  document_id: string;
  user_id: string;
  signed_at: string | null;
  signed_pdf_path: string | null;
  signature_image_path: string | null;
  legal_name: string | null;
  document_name: string | null;
  member_name: string | null;
  playa_name: string | null;
  member_email: string | null;
}

export interface ActiveDocumentMember {
  id: string;
  name: string | null;
  email: string | null;
}

type DocumentWriteOperations = typeof import("./documents-legacy-writes");

export interface DocumentsDomain extends DocumentWriteOperations {
  /**
   * `scope` is the event the member page renders for (#2509 review round 5); without one the API
   * reads its active camp year. `year` is only used by the frozen legacy backend.
   */
  getMemberPage(
    year: number,
    memberId: string,
    scope?: { eventId: string; year?: number },
  ): ReturnType<typeof import("./documents-legacy-member").getMemberPage>;
  createUploadUrl(input: { fileName: string; contentType: string }): Promise<{ uploadUrl: string; path: string }>;
  sign(
    documentId: string,
    signatureDataUrl: string,
    legalName: string,
    memberId: string,
    audit: { ipAddress: string; userAgent: string },
    /** The event the signing page resolved to (`getMemberPage().eventId`); absent or null signs annual. */
    eventId?: string | null,
  ): Promise<string>;
  sourceDownloadUrl(filePath: string, options?: { download?: boolean }): Promise<{ url: string }>;
  signedCopyUrl(signatureId: string, memberId: string): Promise<{ url: string }>;
  listForYear(year: number): Promise<DocumentSummaryRow[]>;
  countActiveMembers(): Promise<number>;
  getById(id: string): Promise<DocumentRow | null>;
  listActiveMembers(): Promise<ActiveDocumentMember[]>;
  listSignatures(input?: { documentId?: string }): Promise<DocumentSignatureRow[]>;
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

function fromApiDocument(row: AdminCampDocument): DocumentRow {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    document_type: row.documentType,
    deadline: row.deadline,
    is_active: row.isActive,
    file_path: row.filePath,
    html_content: typeof row.content === "string" ? row.content : null,
    external_url: row.externalUrl ?? null,
    documenso_template_id: null,
    requires_esignature: row.requiresEsignature,
    year: row.year,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

function fromApiSignature(row: AdminDocumentSignature, documentName?: string): DocumentSignatureRow {
  return {
    id: row.id,
    document_id: row.documentId,
    user_id: row.profile?.id ?? "",
    signed_at: row.signedAt,
    signed_pdf_path: row.signedPdfPath,
    signature_image_path: row.signatureImagePath,
    legal_name: row.signerName,
    document_name: documentName ?? null,
    member_name: [row.profile?.firstName, row.profile?.lastName].filter(Boolean).join(" ") || null,
    playa_name: row.profile?.playaName ?? null,
    member_email: row.profile?.email ?? null,
  };
}

function playaosDocuments(getClient: () => PlayaOSClient): DocumentsDomain {
  return {
    async getMemberPage(_year, _memberId, scope) {
      const page = await getClient().documents.memberPage(scope ?? {});
      const documents = page.documents.map((doc) => ({
        id: doc.id,
        name: doc.name,
        description: doc.description,
        document_type: doc.documentType,
        deadline: doc.deadline,
        file_path: doc.filePath,
        external_url: doc.externalUrl,
        html_content: doc.htmlContent,
        signature_id: doc.signatureId,
        is_signed: doc.isSigned,
        signed_at: doc.signedAt,
      }));
      return {
        defaultLegalName: page.defaultLegalName,
        eventId: page.eventId,
        requiredDocuments: documents.filter((doc) => doc.document_type === "required"),
        resourceDocuments: documents.filter((doc) => doc.document_type === "resource"),
        pastYearGroups: page.pastYearGroups.map((group) => ({
          year: group.year,
          documents: group.documents.map((doc) => ({
            id: doc.id,
            name: doc.name,
            description: doc.description,
            file_path: doc.filePath,
            external_url: doc.externalUrl,
            html_content: doc.htmlContent,
            event_id: doc.eventId,
            event_name: doc.eventName,
          })),
        })),
      };
    },
    async createUploadUrl(input) {
      const target = await getClient().documents.createUploadUrl(input);
      return { uploadUrl: target.uploadUrl, path: target.path };
    },
    async sign(id, dataUrl, signerName, _memberId, audit, eventId) {
      // Sign in the scope the page offered the document in: the API re-authorizes the event
      // (the member's participation, archived state), so the signature completes that event's gate.
      const signature = await getClient().documents.sign(id, {
        ...(eventId ? { eventId } : {}),
        signature: { dataUrl, type: "drawn", signerName },
        strict: true,
        audit,
      });
      return signature.id;
    },
    async sourceDownloadUrl(filePath, options) {
      return getClient().documents.sourceDownloadUrl({ filePath, ...options });
    },
    async signedCopyUrl(id) {
      const { url } = await getClient().documents.signatureDownloadUrl(id);
      return { url };
    },
    async createDocument(data) {
      await getClient().documents.create({
        title: data.name,
        type: data.document_type,
        description: data.description || null,
        deadline: data.deadline || null,
        filePath: data.file_path || null,
        externalUrl: data.external_url || null,
        body: data.html_content || null,
        isActive: true,
      });
    },
    async createContract(data) {
      await getClient().documents.create({
        title: data.name,
        type: "required",
        description: data.description || null,
        deadline: data.deadline || null,
        body: data.html_content,
        isActive: true,
      });
    },
    async updateContract(id, data) {
      await getClient().documents.update(id, {
        title: data.name,
        description: data.description,
        body: data.html_content,
      });
    },
    async toggleDocumentActive(id, isActive) {
      await getClient().documents.update(id, { isActive });
    },
    async getDocumentDownloadUrl(filePath) {
      return getClient().documents.sourceDownloadUrl({ filePath });
    },
    async getSignatureDownloadUrl(id) {
      return getClient().documents.signatureDownloadUrl(id);
    },
    async deleteSignature(id) {
      await getClient().documents.deleteSignature(id);
    },
    async deleteDocument(id) {
      await getClient().documents.delete(id);
    },
    async updateDocument(id, data) {
      await getClient().documents.update(id, { title: data.name, description: data.description });
    },
    async updateDocumentMetadata(id, data) {
      await getClient().documents.update(id, {
        title: data.name,
        description: data.description,
        type: data.document_type,
        deadline: data.deadline,
        isActive: data.is_active,
      });
    },
    async getDocumentSections(id) {
      return getClient().documents.getSections(id);
    },
    async saveDocumentSections(id, sections) {
      await getClient().documents.saveSections(id, { sections });
    },
    async getRenderedContract(id) {
      return getClient().documents.renderContract(id);
    },
    async listForYear(_year) {
      const client = getClient();
      const [documents, memberCount] = await Promise.all([
        client.documents.list({ activeYear: true }),
        client.members.list({ statuses: "active", limit: 1 }),
      ]);
      return documents.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        document_type: row.documentType,
        deadline: row.deadline,
        is_active: row.isActive ?? true,
        file_path: row.filePath,
        html_content: typeof row.content === "string" ? row.content : null,
        signed_count: row.signatureCount,
        total_members: memberCount.total,
      }));
    },
    async countActiveMembers() {
      const page = await getClient().members.list({ statuses: "active", limit: 1 });
      return page.total;
    },
    async getById(id) {
      try {
        return fromApiDocument(await getClient().documents.get(id));
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 404) return null;
        throw error;
      }
    },
    async listActiveMembers() {
      const client = getClient();
      const members: ActiveDocumentMember[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await client.members.list({ statuses: "active", limit: PAGE_LIMIT, cursor });
        members.push(...result.data.map((member) => ({ id: member.id, name: member.name, email: member.email })));
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      return members;
    },
    async listSignatures({ documentId } = {}) {
      const client = getClient();
      const signatures: AdminDocumentSignature[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await client.documents.listSignatures({ documentId, limit: PAGE_LIMIT, cursor });
        signatures.push(...result.data);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      let namesById: Map<string, string> | undefined;
      if (!documentId) {
        namesById = new Map((await client.documents.list()).map((document) => [document.id, document.name]));
      }
      return signatures.map((row) => fromApiSignature(row, namesById?.get(row.documentId)));
    },
  };
}

function legacyDocuments(): DocumentsDomain {
  return {
    async getMemberPage(year, memberId) {
      const legacy = await import("./documents-legacy-member");
      return legacy.getMemberPage(year, memberId);
    },
    async createUploadUrl(input) {
      const path = `${new Date().getFullYear()}/${input.fileName}`;
      const { data, error } = await createServiceClient().storage.from("documents").createSignedUploadUrl(path);
      if (error) throw new ActionError(error.message, "DATABASE");
      return { uploadUrl: data.signedUrl, path };
    },
    async sign(id, dataUrl, signerName, memberId, audit) {
      const legacy = await import("./documents-legacy-member");
      return legacy.sign(id, dataUrl, signerName, memberId, audit);
    },
    async sourceDownloadUrl(filePath, options) {
      const legacy = await import("./documents-legacy-member");
      return legacy.sourceDownloadUrl(filePath, options);
    },
    async signedCopyUrl(id, memberId) {
      const legacy = await import("./documents-legacy-member");
      return legacy.signedCopyUrl(id, memberId);
    },
    async createDocument(data) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.createDocument(data);
    },
    async createContract(data) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.createContract(data);
    },
    async updateContract(id, data) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.updateContract(id, data);
    },
    async toggleDocumentActive(id, isActive) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.toggleDocumentActive(id, isActive);
    },
    async getDocumentDownloadUrl(filePath) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.getDocumentDownloadUrl(filePath);
    },
    async getSignatureDownloadUrl(id) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.getSignatureDownloadUrl(id);
    },
    async deleteSignature(id) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.deleteSignature(id);
    },
    async deleteDocument(id) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.deleteDocument(id);
    },
    async updateDocument(id, data) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.updateDocument(id, data);
    },
    async updateDocumentMetadata(id, data) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.updateDocumentMetadata(id, data);
    },
    async getDocumentSections(id) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.getDocumentSections(id);
    },
    async saveDocumentSections(id, sections) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.saveDocumentSections(id, sections);
    },
    async getRenderedContract(id) {
      const legacy = await import("./documents-legacy-writes");
      return legacy.getRenderedContract(id);
    },
    async listForYear(year) {
      const supabase = await createServiceClient();
      const [{ data: documents }, { count }] = await Promise.all([
        supabase
          .from("documents")
          .select("*, document_signatures(count)")
          .eq("year", year)
          .order("created_at", { ascending: false }),
        supabase.from("profiles").select("*", { count: "exact", head: true }).eq("status", "active"),
      ]);
      return (documents ?? []).map((document) => ({
        id: document.id,
        name: document.name,
        description: document.description,
        document_type: document.document_type,
        deadline: document.deadline,
        is_active: document.is_active ?? true,
        file_path: document.file_path,
        html_content: document.html_content,
        signed_count: document.document_signatures?.[0]?.count ?? 0,
        total_members: count ?? 0,
      }));
    },
    async countActiveMembers() {
      const supabase = await createServiceClient();
      const { count } = await supabase
        .from("profiles")
        .select("*", { count: "exact", head: true })
        .eq("status", "active");
      return count ?? 0;
    },
    async getById(id) {
      const supabase = await createServiceClient();
      const { data, error } = await supabase.from("documents").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
    async listActiveMembers() {
      const supabase = await createServiceClient();
      const { data, error } = await supabase
        .from("profiles")
        .select("id, name, email")
        .eq("status", "active")
        .order("name", { ascending: true });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    async listSignatures({ documentId } = {}) {
      const supabase = await createServiceClient();
      let query = supabase
        .from("document_signatures")
        .select(
          "id, document_id, user_id, signed_at, signed_pdf_path, signature_image_path, legal_name, documents!document_id(name), profiles!user_id(name, email, playa_name)",
        )
        .order("signed_at", { ascending: false });
      if (documentId) query = query.eq("document_id", documentId);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => {
        const profile = row.profiles as { name: string | null; email: string | null; playa_name: string | null } | null;
        const document = row.documents as { name: string } | null;
        return {
          id: row.id,
          document_id: row.document_id,
          user_id: row.user_id,
          signed_at: row.signed_at,
          signed_pdf_path: row.signed_pdf_path,
          signature_image_path: row.signature_image_path,
          legal_name: row.legal_name,
          document_name: document?.name ?? null,
          member_name: profile?.name ?? null,
          playa_name: profile?.playa_name ?? null,
          member_email: profile?.email ?? null,
        };
      });
    },
  };
}

export function buildDocumentsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("documents"),
): DocumentsDomain {
  return backend === "playaos" ? playaosDocuments(getClient) : legacyDocuments();
}
