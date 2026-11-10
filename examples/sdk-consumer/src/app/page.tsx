import { DuesStatusBadge, GivebutterPaymentWidget } from "@playaos/sdk";

interface Props {
  searchParams: Promise<{ member?: string | string[]; event?: string | string[] }>;
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export default async function Page({ searchParams }: Props) {
  const { member, event } = await searchParams;
  const memberId = firstParam(member);
  // Dues belong to an event, and two events can share a year, so the badge needs the event's id.
  const eventId = firstParam(event);

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "48px 24px" }}>
      <header style={{ marginBottom: 40 }}>
        <h1 style={{ fontSize: 28, fontWeight: 700, margin: 0 }}>PlayaOS SDK — drop-in demo</h1>
        <p style={{ color: "#555", marginTop: 8, marginBottom: 0 }}>
          Enter a camp member ID and event ID to preview the SDK components against your live org.
        </p>
      </header>

      <form method="GET" style={{ display: "flex", gap: 8, marginBottom: 40 }}>
        <label
          htmlFor="member"
          style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)" }}
        >
          Member ID
        </label>
        <input
          id="member"
          type="text"
          name="member"
          defaultValue={memberId}
          placeholder="member-id"
          required
          style={{
            flex: 1,
            padding: "10px 12px",
            minHeight: 44,
            border: "1px solid #d1d5db",
            borderRadius: 6,
            fontSize: 14,
            fontFamily: "monospace",
          }}
        />
        <label
          htmlFor="event"
          style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)" }}
        >
          Event ID
        </label>
        <input
          id="event"
          type="text"
          name="event"
          defaultValue={eventId}
          placeholder="event-id"
          required
          style={{
            flex: 1,
            padding: "10px 12px",
            minHeight: 44,
            border: "1px solid #d1d5db",
            borderRadius: 6,
            fontSize: 14,
            fontFamily: "monospace",
          }}
        />
        <button
          type="submit"
          style={{
            padding: "10px 20px",
            minHeight: 44,
            background: "#2563eb",
            color: "#fff",
            border: "none",
            borderRadius: 6,
            fontSize: 14,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          Load
        </button>
      </form>

      {memberId && eventId ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          <section>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>DuesStatusBadge</h2>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Default appearance */}
              <div>
                <p style={{ fontSize: 12, color: "#6b7280", margin: "0 0 6px" }}>Default</p>
                <DuesStatusBadge memberId={memberId} eventId={eventId} />
              </div>
              {/* Branded appearance — via className prop (component-level override).
                  The Provider-level equivalent uses appearance.elements["duesStatusBadge.root"]. */}
              <div>
                <p style={{ fontSize: 12, color: "#6b7280", margin: "0 0 6px" }}>
                  Branded{" "}
                  <code style={{ fontSize: 11 }}>
                    className=&quot;rounded-none border border-current bg-transparent font-mono uppercase
                    tracking-widest&quot;
                  </code>
                </p>
                <DuesStatusBadge
                  memberId={memberId}
                  eventId={eventId}
                  className="rounded-none border border-current bg-transparent font-mono uppercase tracking-widest"
                />
              </div>
            </div>
          </section>

          <section>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
              GivebutterPaymentWidget{" "}
              <code style={{ fontSize: 12, fontWeight: 400, color: "#555" }}>memberId=&quot;{memberId}&quot;</code>
            </h2>
            <GivebutterPaymentWidget memberId={memberId} />
          </section>
        </div>
      ) : (
        <p style={{ color: "#4b5563", fontStyle: "italic" }}>
          Enter a member ID and event ID above to see the widgets.
        </p>
      )}

      <footer style={{ marginTop: 60, paddingTop: 24, borderTop: "1px solid #e5e7eb", fontSize: 13, color: "#6b7280" }}>
        <p style={{ margin: 0 }}>
          Powered by{" "}
          <a href="https://playaos.app" style={{ color: "#2563eb" }}>
            PlayaOS
          </a>{" "}
          ·{" "}
          <a
            href="https://github.com/feeling-mindful/playa-os/tree/main/examples/sdk-consumer"
            style={{ color: "#2563eb" }}
          >
            View source
          </a>
        </p>
      </footer>
    </main>
  );
}
