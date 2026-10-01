import { createTwilioSender, readTwilioConfig, type SmsSender } from "./twilio";

/**
 * Resolve the SMS sender (PLA-1272). Twilio is the chosen provider; returns
 * `null` when the credentials are absent, so callers can keep the flow off.
 */
export function getSmsSender(env: NodeJS.ProcessEnv = process.env): SmsSender | null {
  const config = readTwilioConfig(env);
  return config ? createTwilioSender(config) : null;
}

/** Whether SMS delivery is configured (provider credentials present). */
export function isSmsConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return readTwilioConfig(env) !== null;
}
