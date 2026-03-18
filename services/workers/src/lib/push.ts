/**
 * Push notification service adapter — SNS-based.
 *
 * Sends push notifications via Amazon SNS. Supports:
 *   - Direct to user (via platform endpoint ARN looked up by userId)
 *   - Broadcast to topic (e.g. org-wide or role-based)
 *   - Broadcast to segment (mapped to SNS topic)
 *
 * Env vars:
 *   - SNS_PLATFORM_APPLICATION_ARN: ARN of the SNS platform application
 *   - SNS_TOPIC_PREFIX: prefix for org/role topic ARNs (e.g. "arn:aws:sns:us-west-2:123456789:playa-os-")
 *   - AWS_REGION: SNS region (defaults to us-west-2)
 */

import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";

import { getOrgSettings } from "./dynamodb";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PushTarget =
  | { type: "user"; userId: string }
  | { type: "topic"; topic: string }
  | { type: "segment"; segment: string };

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export type PushParams = PushTarget & PushMessage & { orgId: string };

export type PushResult = { success: true; messageId?: string } | { success: false; error: string };

export interface PushProvider {
  sendToUser(userId: string, title: string, body: string, data?: Record<string, string>): Promise<PushResult>;
  sendToTopic(topic: string, title: string, body: string, data?: Record<string, string>): Promise<PushResult>;
  sendToSegment(segment: string, title: string, body: string, data?: Record<string, string>): Promise<PushResult>;
}

// ---------------------------------------------------------------------------
// SNS Implementation
// ---------------------------------------------------------------------------

const REGION = process.env.AWS_REGION ?? "us-west-2";
const TOPIC_PREFIX = process.env.SNS_TOPIC_PREFIX ?? "";

let snsClient: SNSClient | null = null;

function getSnsClient(): SNSClient {
  if (!snsClient) {
    snsClient = new SNSClient({ region: REGION });
  }
  return snsClient;
}

/**
 * Build the cross-platform push notification message for SNS.
 * SNS requires a JSON message when publishing to platform applications.
 */
function buildPushMessage(title: string, body: string, data?: Record<string, string>): string {
  const payload = {
    default: body,
    GCM: JSON.stringify({
      notification: { title, body },
      data: data ?? {},
    }),
    APNS: JSON.stringify({
      aps: { alert: { title, body }, sound: "default" },
      ...data,
    }),
    APNS_SANDBOX: JSON.stringify({
      aps: { alert: { title, body }, sound: "default" },
      ...data,
    }),
  };
  return JSON.stringify(payload);
}

class SNSPushProvider implements PushProvider {
  async sendToUser(userId: string, title: string, body: string, data?: Record<string, string>): Promise<PushResult> {
    const sns = getSnsClient();

    // The user's SNS endpoint ARN is stored as a DynamoDB attribute or passed
    // as part of the data model. For now, we construct it from the platform
    // application ARN pattern. In production, this would look up the user's
    // registered device endpoint ARN from a device-tokens table.
    const endpointArn = process.env[`SNS_ENDPOINT_${userId}`];
    if (!endpointArn) {
      // Fallback: publish to the user-specific topic
      const userTopic = `${TOPIC_PREFIX}user-${userId}`;
      return this.publishToTopic(userTopic, title, body, data);
    }

    try {
      const command = new PublishCommand({
        TargetArn: endpointArn,
        Message: buildPushMessage(title, body, data),
        MessageStructure: "json",
        Subject: title,
      });

      const result = await sns.send(command);
      return { success: true, messageId: result.MessageId };
    } catch (error) {
      const message = error instanceof Error ? error.message : "SNS publish to user failed";
      return { success: false, error: message };
    }
  }

  async sendToTopic(topic: string, title: string, body: string, data?: Record<string, string>): Promise<PushResult> {
    const topicArn = topic.startsWith("arn:") ? topic : `${TOPIC_PREFIX}${topic}`;
    return this.publishToTopic(topicArn, title, body, data);
  }

  async sendToSegment(
    segment: string,
    title: string,
    body: string,
    data?: Record<string, string>,
  ): Promise<PushResult> {
    // Segments map to SNS topics with a "segment-" prefix
    const topicArn = `${TOPIC_PREFIX}segment-${segment}`;
    return this.publishToTopic(topicArn, title, body, data);
  }

  private async publishToTopic(
    topicArn: string,
    title: string,
    body: string,
    data?: Record<string, string>,
  ): Promise<PushResult> {
    const sns = getSnsClient();

    try {
      const command = new PublishCommand({
        TopicArn: topicArn,
        Message: buildPushMessage(title, body, data),
        MessageStructure: "json",
        Subject: title.length > 100 ? `${title.slice(0, 97)}...` : title,
      });

      const result = await sns.send(command);
      return { success: true, messageId: result.MessageId };
    } catch (error) {
      const message = error instanceof Error ? error.message : "SNS publish to topic failed";
      return { success: false, error: message };
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Send a push notification using SNS.
 * Checks org settings to see if push is enabled. Never throws — returns a result object.
 */
export async function sendPush(params: PushParams): Promise<PushResult> {
  try {
    // Check if push is enabled for this org
    const settings = await getOrgSettings(params.orgId);
    if (settings?.pushEnabled === false) {
      return { success: true };
    }

    const provider = new SNSPushProvider();

    switch (params.type) {
      case "user":
        return provider.sendToUser(params.userId, params.title, params.body, params.data);
      case "topic":
        return provider.sendToTopic(params.topic, params.title, params.body, params.data);
      case "segment":
        return provider.sendToSegment(params.segment, params.title, params.body, params.data);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown push error";
    return { success: false, error: message };
  }
}
