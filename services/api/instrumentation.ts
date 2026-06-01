// Next.js auto-runs this on cold start, before any route handler executes.
// Side-effect importing ./src/lib/sentry triggers Sentry.init() exactly once
// per cold start — identical semantics to the previous handler-entry.ts
// top-level import. Gated on NEXT_RUNTIME so it stays a no-op in Edge.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./src/lib/sentry");
  }
}
