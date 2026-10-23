export const INVITABLE_STATUSES = ["active", "registered"];

export function sanitizeInviteListEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const normalized = email.normalize("NFKC");
  const t = [...normalized]
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 0x20 && c !== 0x7f;
    })
    .join("")
    .replace(/\s+/g, "")
    .trim();
  if (t.length === 0) return null;
  const [localPart, domainPart, ...rest] = t.split("@");
  if (!localPart || !domainPart || rest.length > 0) return null;
  if (!domainPart.includes(".") || domainPart.startsWith(".") || domainPart.endsWith(".")) return null;
  return t;
}

export function sanitizeInviteListName(row: { name: unknown; first_name: unknown; last_name: unknown }): string {
  const parts = [row.first_name, row.last_name].filter(
    (x): x is string => typeof x === "string" && x.trim().length > 0,
  );
  const assembled = parts.join(" ").trim();
  const rawName = typeof row.name === "string" ? row.name.trim() : "";
  let base = assembled || rawName || "Unknown";
  // Normalize Unicode (NFKC) and strip control/replacement characters so
  // mis-encoded CSV names do not leak through the invite preview.
  base = base.normalize("NFKC");
  base = [...base]
    .filter((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 0x20 && c !== 0x7f && c !== 0xfffd;
    })
    .join("");
  base = base.replace(/[<>]/g, "").replace(/\s+/g, " ").trim() || "Unknown";
  return base.length > 200 ? `${base.slice(0, 197)}...` : base;
}
