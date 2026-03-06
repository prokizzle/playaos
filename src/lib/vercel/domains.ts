const VERCEL_TOKEN = process.env.VERCEL_TOKEN;
const VERCEL_TEAM_ID = process.env.VERCEL_TEAM_ID;
const VERCEL_PROJECT_ID = process.env.VERCEL_PROJECT_ID;

function vercelHeaders() {
  return {
    Authorization: `Bearer ${VERCEL_TOKEN}`,
    "Content-Type": "application/json",
  };
}

/**
 * Register a custom domain with the Vercel project.
 * Vercel provisions the cert asynchronously.
 */
export async function addVercelDomain(domain: string): Promise<{ configured: boolean }> {
  if (!VERCEL_TOKEN || !VERCEL_PROJECT_ID) {
    // Skip in environments without Vercel credentials
    return { configured: false };
  }

  const url = `https://api.vercel.com/v9/projects/${VERCEL_PROJECT_ID}/domains${VERCEL_TEAM_ID ? `?teamId=${VERCEL_TEAM_ID}` : ""}`;
  const res = await fetch(url, {
    method: "POST",
    headers: vercelHeaders(),
    body: JSON.stringify({ name: domain }),
  });
  const data = await res.json();
  return { configured: data.verified ?? false };
}

/**
 * Check if a domain is verified by Vercel (DNS propagated + cert ready).
 */
export async function checkVercelDomain(domain: string): Promise<{ verified: boolean }> {
  if (!VERCEL_TOKEN || !VERCEL_PROJECT_ID) {
    return { verified: false };
  }

  const url = `https://api.vercel.com/v9/projects/${VERCEL_PROJECT_ID}/domains/${domain}${VERCEL_TEAM_ID ? `?teamId=${VERCEL_TEAM_ID}` : ""}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${VERCEL_TOKEN}` },
  });
  const data = await res.json();
  return { verified: data.verified ?? false };
}
