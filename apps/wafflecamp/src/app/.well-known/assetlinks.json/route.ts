import { NextResponse } from "next/server";

const SHA256_FINGERPRINT =
  process.env.ANDROID_SHA256_FINGERPRINT ??
  "E2:DC:30:BE:C3:ED:44:4F:B0:36:54:BA:8E:7E:3E:7D:3A:9B:88:F3:45:17:F8:3E:64:8D:E9:05:80:58:A4:E7";
const PACKAGE_NAME = "com.feelingmindful.wafflecamp";

export function GET() {
  const assetlinks = [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: PACKAGE_NAME,
        sha256_cert_fingerprints: [SHA256_FINGERPRINT],
      },
    },
  ];

  return NextResponse.json(assetlinks, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
