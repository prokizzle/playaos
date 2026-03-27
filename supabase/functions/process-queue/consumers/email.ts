/** Process a single email queue message by calling the Resend API. */
export async function processEmailMessage(message: Record<string, unknown>): Promise<void> {
  const { to, subject, html, from, replyTo } = message as {
    to: string;
    subject: string;
    html: string;
    from: string;
    replyTo?: string;
  };

  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (!resendApiKey) throw new Error("RESEND_API_KEY not set");

  const body: Record<string, unknown> = { from, to, subject, html };
  if (replyTo) body.reply_to = replyTo;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`Resend API error ${response.status}: ${errorBody}`);
  }
}
