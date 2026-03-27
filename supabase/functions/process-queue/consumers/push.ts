/** Process a single push queue message by calling the OneSignal API. */
export async function processPushMessage(message: Record<string, unknown>): Promise<void> {
  const { userIds, segments, title, body, category, data } = message as {
    userIds?: string[];
    segments?: string[];
    title: string;
    body: string;
    category: string;
    data?: Record<string, string>;
  };

  const appId = Deno.env.get("ONESIGNAL_APP_ID");
  const apiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
  if (!appId || !apiKey) throw new Error("OneSignal env vars not set");

  const notification: Record<string, unknown> = {
    app_id: appId,
    contents: { en: body },
    headings: { en: title },
  };

  if (segments && segments.length > 0) {
    notification.included_segments = segments;
  } else if (userIds && userIds.length > 0) {
    notification.include_aliases = { external_id: userIds };
  }

  if (category) notification.ios_category = category;
  if (data) notification.data = data;

  const response = await fetch("https://onesignal.com/api/v1/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${apiKey}`,
    },
    body: JSON.stringify(notification),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`OneSignal API error ${response.status}: ${errorBody}`);
  }
}
