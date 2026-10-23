import { NextResponse } from "next/server";
import { clearSessionCookie, getRawSession } from "@/lib/playaos/session";
import { revokeSession } from "@/lib/playaos/oauth";

export async function DELETE(req: Request) {
  // A present Origin is authoritative; Referer must never override a rejected one.
  const source = req.headers.get("origin") ?? req.headers.get("referer");
  try {
    if (!source || new URL(source).origin !== new URL(req.url).origin) {
      return NextResponse.json({ ok: false, reason: "csrf-detected" }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ ok: false, reason: "csrf-detected" }, { status: 403 });
  }
  const session = await getRawSession();
  if (session) await revokeSession(session.accessToken);
  await clearSessionCookie();
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
