import type { Metadata } from "next";

import { AutoRefresh } from "./auto-refresh";
import { getServiceStates, StatusCard } from "./status-data";

export const metadata: Metadata = {
  title: "PlayaOS Status Dashboard",
};

export const revalidate = 60;

export default async function StatusPage() {
  const services = await getServiceStates();

  return (
    <main className="container mx-auto max-w-4xl px-4 py-12">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">PlayaOS Status</h1>
        <p className="mt-1 text-base-content/60">Service health and status dashboard</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {services.map((svc) => (
          <StatusCard key={svc.name} name={svc.name} state={svc.state} />
        ))}
      </div>
      <p className="mt-6 text-center text-base-content/40 text-sm">Last updated: {new Date().toLocaleTimeString()}</p>
      <AutoRefresh />
    </main>
  );
}
