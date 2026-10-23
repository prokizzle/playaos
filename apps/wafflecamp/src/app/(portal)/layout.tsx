import { redirect } from "next/navigation";

import { SentryFeedbackWidget } from "@/components/sentry-feedback-widget";
import { SessionMonitor } from "@/components/session-monitor";
import { PlayaosBackendProvider } from "@/lib/playaos/backend-context";
import { getCurrentMember } from "@/lib/playaos/current-member";
import { globalBackend } from "@/lib/playaos/flag";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  // Session + profile resolve through the PlayaOS facade (PLA-1189). Legacy
  // reads the cookie session; playaos calls GET /members/me with the member
  // token. The page tree is unchanged.
  const member = await getCurrentMember();

  if (!member) {
    redirect("/login");
  }

  return (
    <PlayaosBackendProvider backend={globalBackend()}>
      <div className="min-h-screen bg-base-200">
        <SessionMonitor backend={globalBackend()} />
        <SentryFeedbackWidget user={{ id: member.id, name: member.name ?? "", email: member.email }} />
        {children}
      </div>
    </PlayaosBackendProvider>
  );
}
