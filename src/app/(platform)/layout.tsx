import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const { userId } = await auth();
  if (!userId) redirect("/login");

  return (
    <div className="min-h-screen bg-base-200">
      <header className="navbar bg-base-100 border-b border-base-300 px-4">
        <div className="flex-1">
          <span className="font-bold text-lg">Playa OS</span>
        </div>
      </header>
      <main className="container mx-auto py-8 px-4">{children}</main>
    </div>
  );
}
