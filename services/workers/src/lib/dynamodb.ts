import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";

const TABLE_NAME = process.env.DYNAMODB_ORG_SETTINGS_TABLE ?? "playa-os-org-settings";
const REGION = process.env.AWS_REGION ?? "us-west-2";

let clientInstance: DynamoDBDocumentClient | null = null;

function client(): DynamoDBDocumentClient {
  if (!clientInstance) {
    const baseClient = new DynamoDBClient({ region: REGION });
    clientInstance = DynamoDBDocumentClient.from(baseClient, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
  return clientInstance;
}

export interface OrgSettings {
  orgId: string;
  /** Custom Resend API key — when present, email uses Resend instead of SES */
  resendApiKey?: string;
  /** Custom from address override */
  emailFromAddress?: string;
  /** Custom from name override */
  emailFromName?: string;
  /** Whether push notifications are enabled for this org */
  pushEnabled?: boolean;
  [key: string]: unknown;
}

/** Retrieve org-specific settings from DynamoDB. Returns null if not found. */
export async function getOrgSettings(orgId: string): Promise<OrgSettings | null> {
  try {
    const result = await client().send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { orgId },
      }),
    );
    return (result.Item as OrgSettings) ?? null;
  } catch (_error) {
    return null;
  }
}
