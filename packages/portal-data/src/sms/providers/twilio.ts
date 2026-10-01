/**
 * Twilio SMS sender (PLA-1272).
 *
 * Uses the Twilio REST API directly (no SDK dependency). Credentials live only
 * in server env; the feature is inert until they are set.
 */

export interface SmsSender {
  send(to: string, body: string): Promise<{ id: string | null }>;
}

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  fromNumber: string;
}

export function readTwilioConfig(env: NodeJS.ProcessEnv = process.env): TwilioConfig | null {
  const accountSid = env.TWILIO_ACCOUNT_SID;
  const authToken = env.TWILIO_AUTH_TOKEN;
  const fromNumber = env.TWILIO_FROM_NUMBER;
  if (!accountSid || !authToken || !fromNumber) return null;
  return { accountSid, authToken, fromNumber };
}

export function createTwilioSender(config: TwilioConfig): SmsSender {
  return {
    async send(to, body) {
      const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.accountSid)}/Messages.json`;
      const params = new URLSearchParams({ To: to, From: config.fromNumber, Body: body });
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
        // A stalled vendor connection must not hold the reservation open forever.
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        // Attach the status so callers can tell a bad number (4xx) from an outage (5xx).
        throw Object.assign(new Error(`Twilio send failed: HTTP ${res.status} ${detail.slice(0, 200)}`), {
          status: res.status,
        });
      }
      const json = (await res.json()) as { sid?: string };
      return { id: json.sid ?? null };
    },
  };
}
