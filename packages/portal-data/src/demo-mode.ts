/** Demo deployments must disable every external delivery path, including work queued before a reset. */
export function isDemoMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PLAYAOS_DEMO_MODE === "1";
}
