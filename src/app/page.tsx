import { redirect } from "next/navigation";

// Root route fallback — platform and session-sync requests land here.
// The marketing site gets rewritten to /m in proxy.ts before reaching this.
export default function RootPage() {
  redirect("/dashboard");
}
