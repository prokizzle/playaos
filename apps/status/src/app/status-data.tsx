interface ServiceState {
  status: "ok" | "degraded" | "error";
  timestamp?: string;
  service?: string;
  version?: string;
  uptime?: number;
  environment?: string;
  region?: string | null;
  error?: string;
}

interface ServiceDef {
  name: string;
  url: string;
}

const SERVICES: ServiceDef[] = [
  { name: "Marketing", url: "https://playaos.app/api/status" },
  { name: "Auth", url: "https://auth.playaos.app/api/status" },
  { name: "Platform", url: "https://app.playaos.app/api/status" },
  { name: "API", url: "https://api.playaos.app/status" },
];

async function fetchStatus(url: string): Promise<ServiceState> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000), next: { revalidate: 0 } });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      if (data && typeof data.status === "string") {
        return { ...data, status: data.status as ServiceState["status"] };
      }
      return { status: "degraded", error: `HTTP ${res.status}` };
    }
    return { ...data, status: data?.status ?? "ok" };
  } catch (err) {
    return { status: "error", error: err instanceof Error ? err.message : "Unknown error" };
  }
}

export async function getServiceStates(): Promise<Array<{ name: string; state: ServiceState }>> {
  const results = await Promise.all(
    SERVICES.map(async (svc) => {
      const state = await fetchStatus(svc.url);
      return { name: svc.name, state };
    }),
  );
  return results;
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function StatusCard({ name, state }: { name: string; state: ServiceState }) {
  const statusColor =
    state.status === "ok" ? "text-success" : state.status === "degraded" ? "text-warning" : "text-error";

  const statusBg =
    state.status === "ok"
      ? "bg-success/10 border-success/30"
      : state.status === "degraded"
        ? "bg-warning/10 border-warning/30"
        : "bg-error/10 border-error/30";

  const statusText = state.status === "ok" ? "Operational" : state.status === "degraded" ? "Degraded" : "Down";

  return (
    <div className={`rounded-box border p-5 ${statusBg}`}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold text-lg">{name}</h2>
        <span className={`font-medium text-sm ${statusColor}`}>{statusText}</span>
      </div>
      <div className="space-y-1 text-base-content/70 text-sm">
        {state.version && (
          <div className="flex justify-between">
            <span>Version</span>
            <span className="font-mono">{state.version}</span>
          </div>
        )}
        {state.uptime != null && (
          <div className="flex justify-between">
            <span>Uptime</span>
            <span className="font-mono">{formatUptime(state.uptime)}</span>
          </div>
        )}
        {state.environment && (
          <div className="flex justify-between">
            <span>Environment</span>
            <span>{state.environment}</span>
          </div>
        )}
        {state.region && (
          <div className="flex justify-between">
            <span>Region</span>
            <span>{state.region}</span>
          </div>
        )}
      </div>
      {state.error && <div className="mt-2 rounded bg-error/5 p-2 text-error text-sm">{state.error}</div>}
    </div>
  );
}
