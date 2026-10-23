import { NextRequest } from "next/server";

import { Webhook } from "svix";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PLAYAOS_BACKEND gating for the legacy webhook and unsubscribe routes
 * (ADR-086/095, cutover PR B item 5). Under `playaos` each webhook authenticates
 * first (so the backend state is not disclosed), then answers 410 before
 * creating a database client; the unsubscribe link redirects to a human page.
 * Under `legacy` each route proceeds into its existing handler.
 */

const flag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
const mockCreateServiceClient = vi.hoisted(() => vi.fn());
const mockVerifyGivebutter = vi.hoisted(() => vi.fn());
const mockVerifyUnsubscribe = vi.hoisted(() => vi.fn());
const mockLogWarning = vi.hoisted(() => vi.fn());

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => flag.backend }));
vi.mock("@/lib/supabase/server", () => ({ createServiceClient: mockCreateServiceClient }));
const mockRedirect = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: mockLogWarning, logInfo: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    mockRedirect(path);
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("@/lib/webhooks/verify-signature", () => ({
  buildWebhookSignatureFailureContext: vi.fn(() => ({})),
  verifyGivebutterSignature: mockVerifyGivebutter,
}));
vi.mock("@/lib/email/unsubscribe", () => ({
  verifyUnsubscribeToken: mockVerifyUnsubscribe,
  withUnsubscribeUrl: vi.fn(),
}));
vi.mock("@/lib/email/client", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/storyblok/email-content", () => ({ fetchEmailBaseContent: vi.fn() }));

const givebutter = await import("./givebutter/route");
const resend = await import("./resend/route");
const ses = await import("./ses/route");
const unsubscribe = await import("../unsubscribe/route");

const RESEND_SECRET = "whsec_dGVzdA==";
const SNS_TOPIC = "arn:aws:sns:us-east-1:1:ses";

function post(path: string, body = "{}", headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`http://localhost${path}`, { method: "POST", body, headers });
}

function signedResend(body = "{}"): NextRequest {
  const id = "msg_1";
  const timestamp = new Date();
  const signature = new Webhook(RESEND_SECRET).sign(id, timestamp, body);
  return post("/api/webhooks/resend", body, {
    "svix-id": id,
    "svix-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
    "svix-signature": signature,
  });
}

const SNS_NOTIFICATION = JSON.stringify({
  Type: "Notification",
  TopicArn: SNS_TOPIC,
  Message: JSON.stringify({ eventType: "Delivery", mail: { tags: { emailLogId: ["log-1"] } } }),
});

/** Authenticated requests: each passes its route's signature / origin check. */
const ROUTES = [
  {
    event: "givebutter",
    call: () => {
      mockVerifyGivebutter.mockReturnValue(true);
      return givebutter.POST(post("/api/webhooks/givebutter"));
    },
    playaosEndpoint: "/api/webhooks/givebutter",
  },
  {
    event: "resend",
    call: () => resend.POST(signedResend()),
    playaosEndpoint: "/api/webhooks/resend",
  },
  {
    event: "ses",
    call: () => ses.POST(post("/api/webhooks/ses", SNS_NOTIFICATION) as unknown as Request),
    playaosEndpoint: null,
  },
] as const;

describe("legacy webhook + unsubscribe routes under PLAYAOS_BACKEND", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GIVEBUTTER_WEBHOOK_SECRET", "gb-secret");
    vi.stubEnv("RESEND_WEBHOOK_SECRET", RESEND_SECRET);
    vi.stubEnv("AWS_SNS_SES_TOPIC_ARN", SNS_TOPIC);
  });

  afterEach(() => {
    flag.backend = "legacy";
    vi.unstubAllEnvs();
  });

  describe("playaos", () => {
    beforeEach(() => {
      flag.backend = "playaos";
    });

    it.each(
      ROUTES,
    )("authenticated $event returns 410 naming the PlayaOS owner without touching legacy", async (route) => {
      const res = await route.call();

      expect(res.status).toBe(410);
      const body = await res.json();
      expect(body).toMatchObject({
        error: "Gone",
        reason: "backend=playaos",
        event: route.event,
        playaosEndpoint: route.playaosEndpoint,
      });
      expect(typeof body.message).toBe("string");
      expect(mockCreateServiceClient).not.toHaveBeenCalled();
      expect(mockLogWarning).toHaveBeenCalledWith(
        "Legacy endpoint hit while PlayaOS backend is active",
        expect.objectContaining({ action: `webhook:${route.event}` }),
      );
    });

    it("unauthenticated webhooks are rejected before the backend state is disclosed", async () => {
      mockVerifyGivebutter.mockReturnValue(false);
      const responses = [
        await givebutter.POST(post("/api/webhooks/givebutter")),
        await resend.POST(post("/api/webhooks/resend")),
        await ses.POST(
          post(
            "/api/webhooks/ses",
            JSON.stringify({ Type: "Notification", TopicArn: "arn:other" }),
          ) as unknown as Request,
        ),
      ];

      expect(responses.map((res) => res.status)).toEqual([401, 401, 403]);
      expect(mockCreateServiceClient).not.toHaveBeenCalled();
      expect(mockLogWarning).not.toHaveBeenCalledWith(
        "Legacy endpoint hit while PlayaOS backend is active",
        expect.anything(),
      );
    });

    it("unsubscribe redirects to a human page without touching the token or legacy profile", async () => {
      await expect(unsubscribe.GET(new NextRequest("http://localhost/api/unsubscribe?token=tok"))).rejects.toThrow(
        "NEXT_REDIRECT",
      );

      expect(mockRedirect).toHaveBeenCalledWith("/unsubscribed?error=moved");
      expect(mockVerifyUnsubscribe).not.toHaveBeenCalled();
      expect(mockCreateServiceClient).not.toHaveBeenCalled();
    });
  });

  describe("legacy", () => {
    it("givebutter proceeds to signature verification", async () => {
      mockVerifyGivebutter.mockReturnValue(false);
      const res = await givebutter.POST(post("/api/webhooks/givebutter"));
      expect(res.status).toBe(401);
      expect(mockVerifyGivebutter).toHaveBeenCalledOnce();
    });

    it("resend proceeds to signature verification", async () => {
      const res = await resend.POST(post("/api/webhooks/resend"));
      expect(res.status).toBe(401);
    });

    it("an authenticated ses notification proceeds to update the legacy email log", async () => {
      const maybeSingle = vi.fn().mockResolvedValue({ data: { id: "log-1" }, error: null });
      const chain = { update: () => chain, eq: () => chain, select: () => chain, maybeSingle };
      mockCreateServiceClient.mockReturnValue({ from: () => chain });

      const res = await ses.POST(post("/api/webhooks/ses", SNS_NOTIFICATION) as unknown as Request);

      expect(res.status).toBe(200);
      expect(maybeSingle).toHaveBeenCalledOnce();
    });

    it("ses proceeds to parse the SNS message", async () => {
      const res = await ses.POST(post("/api/webhooks/ses", "not json") as unknown as Request);
      expect(res.status).toBe(400);
    });

    it("unsubscribe proceeds to verify the token and update the legacy profile", async () => {
      mockVerifyUnsubscribe.mockResolvedValue("user-1");
      const eq = vi.fn().mockResolvedValue({ error: null });
      mockCreateServiceClient.mockReturnValue({ from: () => ({ update: () => ({ eq }) }) });

      await expect(unsubscribe.GET(new NextRequest("http://localhost/api/unsubscribe?token=tok"))).rejects.toThrow(
        "NEXT_REDIRECT",
      );
      expect(mockVerifyUnsubscribe).toHaveBeenCalledWith("tok");
      expect(eq).toHaveBeenCalledWith("id", "user-1");
      expect(mockRedirect).toHaveBeenCalledWith("/unsubscribed?success=true");
    });

    it("never logs the gone warning", async () => {
      await ses.POST(post("/api/webhooks/ses", "not json") as unknown as Request);
      expect(mockLogWarning).not.toHaveBeenCalledWith(
        "Legacy endpoint hit while PlayaOS backend is active",
        expect.anything(),
      );
    });
  });
});
