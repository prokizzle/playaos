import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";

const TABLE_NAME = process.env.DYNAMODB_ORG_CONFIG_TABLE ?? "playa-os-org-settings";
const REGION = process.env.AWS_REGION ?? "us-west-2";

function getClient(): DynamoDBDocumentClient {
  const baseClient = new DynamoDBClient({ region: REGION });
  return DynamoDBDocumentClient.from(baseClient, {
    marshallOptions: { removeUndefinedValues: true },
  });
}

let clientInstance: DynamoDBDocumentClient | null = null;

function client(): DynamoDBDocumentClient {
  if (!clientInstance) {
    clientInstance = getClient();
  }
  return clientInstance;
}

export interface OrgSettings {
  orgId: string;
  [key: string]: unknown;
}

/** Retrieve org-specific settings from DynamoDB */
export async function getOrgSettings(orgId: string): Promise<OrgSettings | null> {
  const result = await client().send(
    new GetCommand({
      TableName: TABLE_NAME,
      Key: { orgId },
    }),
  );
  return (result.Item as OrgSettings) ?? null;
}

/** Store org-specific settings in DynamoDB */
export async function putOrgSettings(orgId: string, settings: Record<string, unknown>): Promise<void> {
  await client().send(
    new PutCommand({
      TableName: TABLE_NAME,
      Item: { orgId, ...settings },
    }),
  );
}
