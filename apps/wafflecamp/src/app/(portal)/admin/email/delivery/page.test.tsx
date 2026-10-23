vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => {
    const { buildCommunicationsDomain } = await import("@/lib/playaos/domains/communications");
    return {
      communications: buildCommunicationsDomain(() => {
        throw new Error("legacy");
      }, "legacy"),
    };
  },
}));

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createServiceClient: vi.fn(),
  dismissQueuedEmail: vi.fn(),
  retryAllFailed: vi.fn(),
  retryEmail: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: mocks.createServiceClient,
}));

vi.mock("@/app/(portal)/admin/email/delivery/actions", () => ({
  dismissQueuedEmail: mocks.dismissQueuedEmail,
  retryAllFailed: mocks.retryAllFailed,
  retryEmail: mocks.retryEmail,
}));

import EmailDeliveryPage, {
  getRetryUnavailableReason,
  isRetryableEmailLog,
  isTabKey,
  Pagination,
  StatusBadge,
  TabNav,
} from "./page";

interface SupabaseResponse {
  count: number | null;
  data: unknown[] | null;
  error: Error | null;
}

interface SupabaseQueryPlan {
  terminalMethod: "eq" | "gte" | "in" | "neq" | "not" | "range";
}

function successResponse({ count = 0, data = null }: Partial<SupabaseResponse> = {}): SupabaseResponse {
  return { count, data, error: null };
}

function errorResponse(message: string): SupabaseResponse {
  return { count: null, data: null, error: new Error(message) };
}

class SupabaseQueryMock {
  eq = vi.fn(() => this.resolveIfTerminal("eq"));
  gte = vi.fn(() => this.resolveIfTerminal("gte"));
  in = vi.fn(() => this.resolveIfTerminal("in"));
  neq = vi.fn(() => this.resolveIfTerminal("neq"));
  not = vi.fn(() => this.resolveIfTerminal("not"));
  order = vi.fn(() => this);
  range = vi.fn(() => this.resolveIfTerminal("range"));
  select = vi.fn(() => this);

  constructor(
    private readonly response: SupabaseResponse,
    private readonly plan: SupabaseQueryPlan,
  ) {}

  private resolveIfTerminal(method: SupabaseQueryPlan["terminalMethod"]) {
    return method === this.plan.terminalMethod ? Promise.resolve(this.response) : this;
  }
}

function setupSupabase(responses: SupabaseResponse[], plans: SupabaseQueryPlan[]) {
  const pendingResponses = [...responses];
  const pendingPlans = [...plans];
  const builders: SupabaseQueryMock[] = [];
  const from = vi.fn(() => {
    const builder = new SupabaseQueryMock(
      pendingResponses.shift() ?? successResponse(),
      pendingPlans.shift() ?? { terminalMethod: "gte" },
    );
    builders.push(builder);
    return builder;
  });

  mocks.createServiceClient.mockReturnValue({ from });
  return { builders, from };
}

function setupDeliveryPageSupabase(logs: unknown[] = [], overrides: Partial<Record<number, SupabaseResponse>> = {}) {
  const responses = [
    successResponse({ count: 12 }),
    successResponse({ count: 10 }),
    successResponse({ count: 3 }),
    successResponse({ count: 2 }),
    successResponse({
      data: [
        { recipient_email: "member@example.com", template_id: "payment_reminder" },
        { recipient_email: "   ", template_id: "payment_reminder" },
      ],
    }),
    successResponse({ count: 3 }),
    successResponse({ count: 2 }),
    successResponse({ count: 10 }),
    successResponse({ count: 1 }),
    successResponse({ data: logs }),
  ].map((response, index) => overrides[index] ?? response);

  return setupSupabase(responses, [
    { terminalMethod: "gte" },
    { terminalMethod: "gte" },
    { terminalMethod: "gte" },
    { terminalMethod: "eq" },
    { terminalMethod: "neq" },
    { terminalMethod: "in" },
    { terminalMethod: "in" },
    { terminalMethod: "in" },
    { terminalMethod: "in" },
    { terminalMethod: "range" },
  ]);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("isTabKey", () => {
  it("returns true for valid keys", () => {
    expect(isTabKey("failed")).toBe(true);
    expect(isTabKey("queued")).toBe(true);
    expect(isTabKey("succeeded")).toBe(true);
    expect(isTabKey("retried")).toBe(true);
  });
  it("returns false for invalid keys", () => {
    expect(isTabKey("toString")).toBe(false);
  });
  it("returns false for undefined", () => {
    expect(isTabKey(undefined)).toBe(false);
  });
});

describe("isRetryableEmailLog", () => {
  it("requires a recipient and supported template", () => {
    expect(isRetryableEmailLog({ recipient_email: "member@example.com", template_id: "payment_reminder" })).toBe(true);
    expect(isRetryableEmailLog({ recipient_email: null, template_id: "payment_reminder" })).toBe(false);
    expect(isRetryableEmailLog({ recipient_email: "", template_id: "payment_reminder" })).toBe(false);
    expect(isRetryableEmailLog({ recipient_email: "   ", template_id: "payment_reminder" })).toBe(false);
    expect(isRetryableEmailLog({ recipient_email: "\t", template_id: "payment_reminder" })).toBe(false);
    expect(isRetryableEmailLog({ recipient_email: 123, template_id: "payment_reminder" })).toBe(false);
    expect(isRetryableEmailLog({ recipient_email: "member@example.com", template_id: null })).toBe(false);
    expect(isRetryableEmailLog({ recipient_email: "member@example.com", template_id: "legacy-template" })).toBe(false);
  });
});

describe("getRetryUnavailableReason", () => {
  it("surfaces explicit reasons for unsupported retry integrations", () => {
    expect(getRetryUnavailableReason({ recipient_email: null, template_id: "payment_reminder" })).toBe(
      "Missing recipient email.",
    );
    expect(getRetryUnavailableReason({ recipient_email: "   ", template_id: "payment_reminder" })).toBe(
      "Missing recipient email.",
    );
    expect(getRetryUnavailableReason({ recipient_email: 123, template_id: "payment_reminder" })).toBe(
      "Missing recipient email.",
    );
    expect(getRetryUnavailableReason({ recipient_email: "member@example.com", template_id: "payment_nudge" })).toBe(
      "Bulk payment nudges do not store per-recipient retry variables yet; resend from the dues workflow.",
    );
    expect(getRetryUnavailableReason({ recipient_email: "member@example.com", template_id: "legacy-template" })).toBe(
      "No retry renderer is registered for this template ID.",
    );
    expect(getRetryUnavailableReason({ recipient_email: "member@example.com", template_id: null })).toBe(
      "Missing template ID.",
    );
  });
});

describe("StatusBadge", () => {
  it("renders sent status", () => {
    render(<StatusBadge status="sent" />);
    expect(screen.getByText("Sent")).toBeInTheDocument();
  });

  it("renders delivered status", () => {
    render(<StatusBadge status="delivered" />);
    expect(screen.getByText("Delivered")).toBeInTheDocument();
  });

  it("renders failed status", () => {
    render(<StatusBadge status="failed" />);
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });

  it("renders bounced and complained statuses as failures", () => {
    render(
      <>
        <StatusBadge status="bounced" />
        <StatusBadge status="complained" />
      </>,
    );

    expect(screen.getByText("Bounced")).toBeInTheDocument();
    expect(screen.getByText("Complained")).toBeInTheDocument();
  });

  it("renders queued status", () => {
    render(<StatusBadge status="queued" />);
    expect(screen.getByText("Queued")).toBeInTheDocument();
  });

  it("renders retried status", () => {
    render(<StatusBadge status="retried" />);
    expect(screen.getByText("Retried")).toBeInTheDocument();
  });

  it("renders unknown status as plain text", () => {
    render(<StatusBadge status="unknown" />);
    expect(screen.getByText("unknown")).toBeInTheDocument();
  });
});

describe("TabNav", () => {
  it("marks the active tab as current navigation", () => {
    render(<TabNav active="queued" counts={{ failed: 3, queued: 2, succeeded: 10, retried: 1 }} />);

    expect(screen.getByRole("link", { name: /queued2/i })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /failed3/i })).not.toHaveAttribute("aria-current");
  });
});

describe("Pagination", () => {
  it("labels previous and next arrow links", () => {
    render(<Pagination tab="failed" page={2} total={75} />);

    expect(screen.getByRole("link", { name: "Previous page" })).toHaveAttribute("href", "?tab=failed&page=1");
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "?tab=failed&page=3");
  });

  it("clamps the page range when page exceeds total pages", () => {
    render(<Pagination tab="failed" page={99} total={30} />);

    expect(screen.getByText("26–30 of 30")).toBeInTheDocument();
  });
});

describe("EmailDeliveryPage", () => {
  it("renders retry controls only for retryable rows and keeps dismiss for queued rows", async () => {
    setupDeliveryPageSupabase([
      {
        id: "retryable",
        recipient_email: "member@example.com",
        subject: "Retry me",
        email_type: "dues",
        template_id: "payment_reminder",
        status: "failed",
        error: "Temporary failure",
        retry_count: 0,
        sent_at: "2026-05-10T12:00:00Z",
        created_at: "2026-05-10T11:45:00Z",
      },
      {
        id: "legacy",
        recipient_email: "legacy@example.com",
        subject: "Unsupported",
        email_type: "legacy",
        template_id: "legacy-template",
        status: "failed",
        error: null,
        retry_count: 0,
        sent_at: "2026-05-10T12:00:00Z",
        created_at: "2026-05-10T11:45:00Z",
      },
      {
        id: "queued",
        recipient_email: null,
        subject: "Queued",
        email_type: "queue",
        template_id: "payment_reminder",
        status: "queued",
        error: null,
        retry_count: 0,
        sent_at: null,
        created_at: "2026-05-10T11:45:00Z",
      },
    ]);

    render(await EmailDeliveryPage({ searchParams: Promise.resolve({ tab: "failed", page: "1" }) }));

    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Retry All (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dismiss email" })).toBeInTheDocument();
    expect(screen.getAllByText("Retry unavailable")).toHaveLength(2);
  });

  it("queries bounced and complained rows in the failed tab", async () => {
    const { builders } = setupDeliveryPageSupabase();

    render(await EmailDeliveryPage({ searchParams: Promise.resolve({ tab: "failed", page: "1" }) }));

    expect(builders[2].in).toHaveBeenCalledWith("status", ["failed", "bounced", "complained"]);
    expect(builders[4].select).toHaveBeenCalledWith("recipient_email, template_id");
    expect(builders[4].not).toHaveBeenCalledWith("recipient_email", "is", null);
    expect(builders[4].neq).toHaveBeenCalledWith("recipient_email", "");
    expect(builders[9].in).toHaveBeenCalledWith("status", ["failed", "bounced", "complained"]);
  });

  it("renders created_at as queued time on the queued tab", async () => {
    const queuedAt = "2026-05-10T11:45:00Z";
    setupDeliveryPageSupabase([
      {
        id: "queued",
        recipient_email: "queued@example.com",
        subject: "Queued message",
        email_type: "queue",
        template_id: "payment_reminder",
        status: "queued",
        error: null,
        retry_count: 0,
        sent_at: null,
        created_at: queuedAt,
      },
    ]);

    render(await EmailDeliveryPage({ searchParams: Promise.resolve({ tab: "queued", page: "1" }) }));

    expect(screen.getByText("Queued At")).toBeInTheDocument();
    expect(screen.getByText(new Date(queuedAt).toLocaleString())).toBeInTheDocument();
  });

  it("throws when count queries fail instead of rendering zeroes", async () => {
    setupDeliveryPageSupabase([], { 2: errorResponse("count failed") });

    await expect(EmailDeliveryPage({ searchParams: Promise.resolve({ tab: "failed", page: "1" }) })).rejects.toThrow(
      "Failed to load email delivery counts",
    );
  });
});
