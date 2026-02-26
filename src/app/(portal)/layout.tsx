import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { UserbackProvider } from "@/components/userback-provider";
import { createClient } from "@/lib/supabase/server";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  // Storyblok Visual Editor preview: skip auth (third-party cookies blocked in iframe)
  const headerList = await headers();
  if (headerList.get("x-storyblok-preview") === "1") {
    return <div className="min-h-screen bg-base-200">{children}</div>;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase.from("profiles").select("role, name, email").eq("id", user.id).single();

  const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";

  return (
    <div className="min-h-screen bg-base-200">
      {isAdmin && profile && (
        <UserbackProvider user={{ id: user.id, name: profile.name ?? "", email: profile.email ?? user.email ?? "" }} />
      )}
      {children}
    </div>
  );
}
