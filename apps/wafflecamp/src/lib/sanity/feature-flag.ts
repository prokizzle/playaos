export function isMarketingSiteEnabled(): boolean {
  return process.env.NEXT_PUBLIC_MARKETING_SITE_ENABLED === "true";
}
