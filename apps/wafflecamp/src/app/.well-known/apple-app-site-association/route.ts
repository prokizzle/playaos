import { NextResponse } from "next/server";

const TEAM_ID = process.env.APPLE_TEAM_ID ?? "W4MZM2YEAU";
const BUNDLE_ID = "com.feelingmindful.wafflecamp";

export function GET() {
  const aasa = {
    applinks: {
      details: [
        {
          appIDs: [`${TEAM_ID}.${BUNDLE_ID}`],
          components: [{ "/": "/member/*" }, { "/": "/auth/callback*" }, { "/": "/join" }],
        },
      ],
    },
    webcredentials: {
      apps: [`${TEAM_ID}.${BUNDLE_ID}`],
    },
  };

  return NextResponse.json(aasa, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
