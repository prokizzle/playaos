"use server";

import { draftMode } from "next/headers";

export async function disableDraftMode() {
  const dm = await draftMode();
  dm.disable();
  // Small delay so the caller can show a loading state before the page refreshes.
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
