/**
 * Email retry observability (PLA-739).
 *
 * Logs structured metrics for monitoring sender reputation:
 * - Per-domain delivery rate
 * - Bounce rate (alert at 2%, block at 5% per AWS SES)
 * - Retry queue depth + DLQ growth
 * - Per-campaign success rates
 *
 * Uses console.info (picked up by Vercel structured logging + Sentry)
 * so metrics are queryable in log viewers without a separate pipeline.
 */

export interface RetryMetrics {
  domain: string;
  delivered: number;
  bounced: number;
  complained: number;
  retried: number;
  dead: number;
}

/**
 * Log the current retry queue depth for monitoring.
 * Called by the cron endpoint after each processing run.
 */
export function logQueueDepth(metrics: {
  pending: number;
  inProgress: number;
  dead: number;
  suppressed: number;
}): void {
  // biome-ignore lint/suspicious/noConsole: structured Vercel log line
  console.info(
    JSON.stringify({
      event: "email_retry_queue_depth",
      pending: metrics.pending,
      in_progress: metrics.inProgress,
      dead: metrics.dead,
      suppressed: metrics.suppressed,
      timestamp: new Date().toISOString(),
    }),
  );
}

/**
 * Log per-domain delivery metrics.
 * Alert threshold: bounce rate > 2% (warning), > 5% (critical per AWS SES).
 */
export function logDomainMetrics(metrics: RetryMetrics[]): void {
  for (const m of metrics) {
    const total = m.delivered + m.bounced + m.complained;
    if (total === 0) continue;
    const bounceRate = (m.bounced + m.complained) / total;

    // biome-ignore lint/suspicious/noConsole: structured Vercel log line
    console.info(
      JSON.stringify({
        event: "email_retry_domain_metrics",
        domain: m.domain,
        delivered: m.delivered,
        bounced: m.bounced,
        complained: m.complained,
        retried: m.retried,
        dead: m.dead,
        bounce_rate: Math.round(bounceRate * 10000) / 100,
        severity: bounceRate > 0.05 ? "critical" : bounceRate > 0.02 ? "warning" : "ok",
        timestamp: new Date().toISOString(),
      }),
    );
  }
}
