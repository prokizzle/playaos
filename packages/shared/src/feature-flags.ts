import {
  AppConfigDataClient,
  GetLatestConfigurationCommand,
  StartConfigurationSessionCommand,
} from "@aws-sdk/client-appconfigdata";

const client = new AppConfigDataClient({ region: process.env.AWS_REGION || "us-east-1" });

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

// Cache config locally with TTL
let cachedConfig: Record<string, unknown> | null = null;
let lastFetch = 0;
let sessionToken: string | null = null;
const CACHE_TTL = 60_000; // 1 minute

export async function getFeatureFlags(): Promise<Record<string, unknown>> {
  if (cachedConfig && Date.now() - lastFetch < CACHE_TTL) return cachedConfig;

  if (!sessionToken) {
    const session = await client.send(
      new StartConfigurationSessionCommand({
        ApplicationIdentifier: requireEnv("APPCONFIG_APP_ID"),
        EnvironmentIdentifier: requireEnv("APPCONFIG_ENV_ID"),
        ConfigurationProfileIdentifier: requireEnv("APPCONFIG_PROFILE_ID"),
      }),
    );
    // biome-ignore lint/style/noNonNullAssertion: AWS SDK guarantees token presence on success
    sessionToken = session.InitialConfigurationToken!;
  }

  const response = await client.send(new GetLatestConfigurationCommand({ ConfigurationToken: sessionToken }));
  // biome-ignore lint/style/noNonNullAssertion: AWS SDK guarantees token presence on success
  sessionToken = response.NextPollConfigurationToken!;

  if (response.Configuration && response.Configuration.length > 0) {
    const text = new TextDecoder().decode(response.Configuration);
    cachedConfig = JSON.parse(text);
    lastFetch = Date.now();
  }

  return cachedConfig || {};
}

export async function getFlag<T = boolean>(key: string, defaultValue: T): Promise<T> {
  const flags = await getFeatureFlags();
  return (flags[key] as T) ?? defaultValue;
}

// Per-org overrides from DynamoDB
export async function getOrgFlag<T = boolean>(_orgId: string, key: string, defaultValue: T): Promise<T> {
  // TODO: Check DynamoDB feature-flags table for org-specific override
  // Fall back to AppConfig global value
  return getFlag(key, defaultValue);
}
