import { handleReceivingRequest } from "@playa-os/portal-data/email/receiving/handler";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  return handleReceivingRequest(request, (await params).provider);
}
