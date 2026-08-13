import { getCampBranding } from "@playa-os/portal-data/config/camp";

interface UnsubscribeFooterProps {
  unsubscribeUrl: string;
  /** The org's own name, from `organizations.name` (PLA-1101). Without it this falls back to
   * `getCampBranding()`, which reads a process-wide env var — one value for every tenant. */
  campName?: string;
}

export function UnsubscribeFooter({ unsubscribeUrl, campName }: UnsubscribeFooterProps) {
  const camp = { name: campName ?? getCampBranding().name };
  return (
    <div
      style={{
        marginTop: "32px",
        paddingTop: "16px",
        borderTop: "1px solid #e5e7eb",
        textAlign: "center",
        fontSize: "12px",
        color: "#6b7280",
      }}
    >
      <p style={{ margin: 0 }}>You received this email because you signed up for {camp.name} updates.</p>
      <p style={{ margin: "8px 0 0 0" }}>
        <a href={unsubscribeUrl} style={{ color: "#6b7280", textDecoration: "underline" }}>
          Unsubscribe from marketing emails
        </a>
      </p>
    </div>
  );
}
