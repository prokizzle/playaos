import { ApiClientError, type PlayaOSClient } from "@playaos/api-client";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { SEGMENT_KEYS, type SegmentCounts } from "@/types/segments";

import { type PlayaosBackend, resolveBackend } from "../flag";

type Email = typeof import("./communications-legacy");
type Delivery = typeof import("./email-delivery-legacy");
type Push = typeof import("./notifications-legacy");
export interface CommunicationsDomain {
  getFilteredRecipients: Email["getFilteredRecipients"];
  getAvailableTags: Email["getAvailableTags"];
  searchMembers: Email["searchMembers"];
  getSegmentCounts(): Promise<SegmentCounts>;
  sendBroadcast(
    formData: FormData,
  ): Promise<{ sent?: number; failed?: number; total?: number; status?: "queued" | "sent"; error?: string }>;
  sendSegmentBroadcast: Email["sendSegmentBroadcast"];
  triggerContactSync: Email["triggerContactSync"];
  setupContactSync: Email["setupContactSync"];
  syncEmailTemplates: Email["syncEmailTemplates"];
  getEmailPreviewHtml: Email["getEmailPreviewHtml"];
  getEmailCmsPreview: Email["getEmailCmsPreview"];
  retryEmail: Delivery["retryEmail"];
  retryAllFailed: Delivery["retryAllFailed"];
  dismissQueuedEmail: Delivery["dismissQueuedEmail"];
  getDeliveryPage: typeof import("./email-delivery-legacy-page").getDeliveryPage;
  getHistory(): Promise<{
    broadcasts: {
      id: string | null;
      subject: string | null;
      recipient_count: number | null;
      sent_at: string | null;
      preparation_status?: string | null;
    }[];
    senderMap: Map<string, string | undefined>;
  }>;
  listInbox(memberId: string): ReturnType<PlayaOSClient["notifications"]["list"]>;
  getNotificationHistory: Push["getNotificationHistory"];
  sendPushNotification(input: Parameters<Push["sendPushNotification"]>[0]): Promise<{ sent: number; queued?: boolean }>;
}
export function buildCommunicationsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("communications"),
): CommunicationsDomain {
  const legacyEmail = () => import("./communications-legacy");
  return {
    async getFilteredRecipients(criteria) {
      if (backend === "legacy") return (await legacyEmail()).getFilteredRecipients(criteria);
      return getClient().emails.recipients(criteria);
    },
    async getAvailableTags() {
      if (backend === "legacy") return (await legacyEmail()).getAvailableTags();
      return (await getClient().emails.composerOptions()).tags;
    },
    async searchMembers(q) {
      if (backend === "legacy") return (await legacyEmail()).searchMembers(q);
      return (await getClient().emails.composerOptions({ q })).members;
    },
    async getSegmentCounts() {
      if (backend === "legacy") return (await legacyEmail()).getSegmentCounts();
      return (await getClient().emails.composerOptions()).segmentCounts;
    },
    async sendBroadcast(data) {
      if (backend === "legacy") return (await legacyEmail()).sendBroadcast(data);
      try {
        let filter: unknown = {};
        const rawFilter = data.get("filter");
        if (rawFilter) {
          try {
            filter = JSON.parse(String(rawFilter));
          } catch {
            return { error: "Invalid filter JSON" };
          }
        }
        const { filterCriteriaSchema } = await import("./communications-inputs");
        const parsed = filterCriteriaSchema.safeParse(filter);
        if (!parsed.success) return { error: parsed.error.errors[0]?.message ?? "Invalid filter criteria" };
        const member = await getClient().members.get("me");
        const subject = String(data.get("subject") ?? "");
        const result = await getClient().emails.broadcast({
          subject,
          body: String(data.get("body") ?? ""),
          filter: parsed.data,
        });
        invalidate.adminEmail();
        if (!("status" in result && result.status === "queued")) {
          track(member.id, EVENTS.BROADCAST_SENT, { recipientCount: result.total, subject });
        }
        return result;
      } catch (error) {
        return { error: error instanceof Error ? error.message : "Failed to send broadcast" };
      }
    },
    async sendSegmentBroadcast(data) {
      if (backend === "legacy") return (await legacyEmail()).sendSegmentBroadcast(data);
      const subject = String(data.get("subject") ?? "");
      const body = String(data.get("body") ?? "");
      const rawSegmentKey = String(data.get("segmentKey") ?? "");
      const segmentKey = SEGMENT_KEYS.find((key) => key === rawSegmentKey);
      if (!subject || !body || !rawSegmentKey) return { error: "Subject, body, and segment are required" };
      if (!segmentKey) return { error: `Invalid segment key: "${rawSegmentKey}"` };
      try {
        const member = await getClient().members.get("me");
        await getClient().emails.broadcast({ subject, body, segmentKey });
        invalidate.adminEmail();
        track(member.id, EVENTS.SEGMENT_BROADCAST_SENT, { segmentKey, subject });
        return { success: true };
      } catch (error) {
        return { error: error instanceof Error ? error.message : "Failed to send segment broadcast" };
      }
    },
    async triggerContactSync() {
      return backend === "legacy" ? (await legacyEmail()).triggerContactSync() : getClient().emails.syncContacts();
    },
    async setupContactSync() {
      return backend === "legacy" ? (await legacyEmail()).setupContactSync() : getClient().emails.setupContacts();
    },
    async syncEmailTemplates() {
      return backend === "legacy" ? (await legacyEmail()).syncEmailTemplates() : getClient().emails.syncTemplates();
    },
    async getEmailPreviewHtml(id) {
      if (backend === "legacy") return (await legacyEmail()).getEmailPreviewHtml(id);
      try {
        return await getClient().emails.previewTemplate(id);
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 404) return null;
        throw error;
      }
    },
    async getEmailCmsPreview(id) {
      if (backend === "legacy") return (await legacyEmail()).getEmailCmsPreview(id);
      try {
        return await getClient().emails.cmsPreview(id);
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 404) return null;
        throw error;
      }
    },
    async retryEmail(id) {
      if (backend === "legacy") return (await import("./email-delivery-legacy")).retryEmail(id);
      await getClient().emails.retryLog(id);
      invalidate.adminEmailDelivery();
    },
    async retryAllFailed() {
      if (backend === "legacy") return (await import("./email-delivery-legacy")).retryAllFailed();
      const result = await getClient().emails.retryFailed();
      invalidate.adminEmailDelivery();
      return result;
    },
    async dismissQueuedEmail(id) {
      if (backend === "legacy") return (await import("./email-delivery-legacy")).dismissQueuedEmail(id);
      await getClient().emails.dismissLog(id);
      invalidate.adminEmailDelivery();
    },
    async getDeliveryPage(tab, page) {
      if (backend === "legacy") return (await import("./email-delivery-legacy-page")).getDeliveryPage(tab, page);
      const result = await getClient().emails.deliveryPage({ tab, page });
      return {
        ...result,
        logs: result.logs.map((log) => ({
          id: log.id,
          recipient_email: log.recipientEmail,
          subject: log.subject,
          email_type: log.emailType,
          template_id: log.templateId,
          status: log.status,
          error: log.error,
          retry_count: log.retryCount,
          sent_at: log.sentAt,
          created_at: log.createdAt,
        })),
      };
    },
    async getHistory() {
      if (backend === "legacy") return (await import("./email-history-legacy")).getHistory();
      const { broadcasts: rows } = await getClient().emails.history();
      return {
        broadcasts: rows.map((row) => ({
          id: row.id,
          subject: row.subject,
          recipient_count: row.recipientCount,
          sent_at: row.sentAt,
          preparation_status:
            "preparationStatus" in row && typeof row.preparationStatus === "string" ? row.preparationStatus : null,
        })),
        senderMap: new Map(rows.map((row) => [row.id, row.senderName ?? undefined])),
      };
    },
    listInbox(memberId) {
      return getClient().notifications.list({ recipientId: memberId, limit: 100, status: "sent" });
    },
    async getNotificationHistory() {
      if (backend === "legacy") return (await import("./notifications-legacy")).getNotificationHistory();
      return (await getClient().notifications.list({ limit: 20 })).map((row) => ({
        id: row.id,
        category: row.category,
        title: row.title,
        body: row.body,
        data: row.data ?? {},
        status: row.status ?? "pending",
        error: row.error,
        sent_at: row.sentAt,
        created_at: row.createdAt,
      }));
    },
    async sendPushNotification(input) {
      if (backend === "legacy") return (await import("./notifications-legacy")).sendPushNotification(input);
      const result = await getClient().notifications.dispatch(input);
      invalidate.adminEmail();
      return { sent: result.recipientCount, queued: true };
    },
  };
}
