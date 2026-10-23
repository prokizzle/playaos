// app/admin/layout.tsx
import { redirect } from "next/navigation";
import { AdminShellLayout } from "@playaos/ui-default";
import { getSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import { SignOutButton } from "./_components/SignOutButton";
import { AdminNav } from "./_components/AdminNav";

export const metadata = {
  title: "BRC Admin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getSession();
  if (!ctx) redirect("/sign-in?return_to=/admin");

  const member = await playaos.members.get(ctx.claims.profileId).catch(() => null);
  const displayName =
    member?.name ||
    [member?.firstName, member?.lastName].filter(Boolean).join(" ").trim() ||
    ctx.claims.email ||
    ctx.claims.name ||
    ctx.claims.profileId;

  return (
    <div data-theme="brc">
      <AdminShellLayout
      orgName="BRC Pickleball Club"
      profileName={displayName}
      navSlot={<AdminNav />}
      sidebarFooter={<SignOutButton />}
      memberViewHref="/member"
    >
      {children}
    </AdminShellLayout>
    </div>
  );
}
