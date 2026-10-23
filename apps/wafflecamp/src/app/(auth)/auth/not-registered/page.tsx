import type { Metadata } from "next";

import { notFoundUnderPlayaos } from "@/lib/playaos/dispositions";

import { NotRegisteredContent } from "./not-registered-content";

export const metadata: Metadata = {
  title: "Account Not Registered | Waffles & House",
};

export default function NotRegisteredPage() {
  notFoundUnderPlayaos();
  return <NotRegisteredContent />;
}
