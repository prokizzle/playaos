interface UnsubscribeFooterProps {
  unsubscribeUrl: string;
}

export function UnsubscribeFooter({ unsubscribeUrl }: UnsubscribeFooterProps) {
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
      <p style={{ margin: 0 }}>You received this email because you signed up for Waffles & House updates.</p>
      <p style={{ margin: "8px 0 0 0" }}>
        <a href={unsubscribeUrl} style={{ color: "#6b7280", textDecoration: "underline" }}>
          Unsubscribe from marketing emails
        </a>
      </p>
    </div>
  );
}
