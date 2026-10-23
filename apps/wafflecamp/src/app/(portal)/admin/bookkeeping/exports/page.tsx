import Link from "next/link";
import { redirect } from "next/navigation";

import { ChefHat, Download, Package, Sheet, Zap } from "lucide-react";
import type { Metadata } from "next";

import {
  exportAllPackets,
  exportInfrastructurePacket,
  exportKitchenPacket,
  exportMasterPacket,
} from "@/app/(portal)/admin/bookkeeping/exports/actions";
import { PageHeader } from "@/components/page-header";
import { getPlayaos } from "@/lib/playaos";
import { getPlayaosPortalUrl } from "@/lib/playaos/env";
import { globalBackend } from "@/lib/playaos/flag";
import { getMemberToken } from "@/lib/playaos/token";

import { ExportButtons, SyncCamperInfoButton } from "./export-buttons";

export const metadata: Metadata = {
  title: "Exports | Bookkeeping",
  description: "Export camp data and generate ops binder hard copies",
};

export default async function ExportPage() {
  const portalExportUrl = globalBackend() === "playaos" ? getPlayaosPortalUrl("/admin/export") : null;
  const memberToken = await getMemberToken();
  if (!memberToken) {
    redirect("/login");
  }

  // Operational year + preview counts through the facade (PLA-1189).
  const { year, memberCount, menuCount, shelterCount } = await getPlayaos(memberToken).bookkeeping.getExportPreview();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ops Binder Export"
        subtitle={`Generate fail-safe hard copies for offline use on the playa. Default year: ${year}.`}
      />
      <div className="card border border-primary/30 bg-primary/10">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Download className="h-5 w-5 text-primary" />
            Export All for Ops Binder
          </h2>
          <p className="text-base-content/60 text-sm">Download all packets as separate CSV files ready for printing</p>
          {portalExportUrl ? (
            <Link href={portalExportUrl} className="btn btn-primary w-full">
              Download All Packets
            </Link>
          ) : (
            <ExportButtons label="Download All Packets" fullWidth actions={{ exportAction: exportAllPackets }} />
          )}
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="card border border-secondary/30 bg-secondary/10">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Sheet className="h-5 w-5 text-secondary" />
              Google Sheet export
            </h2>
            <p className="text-base-content/60 text-sm">
              Pushes live camp data to the Google Sheet linked through your SheetDB connection. Add a worksheet once for
              each tab name (SheetDB does not create tabs automatically): Members, Shift signups, Shelters, Power,
              Headcount, Dietary, Menu. Each tab is cleared and refilled on sync to match the CSV packets on this page.
            </p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Active members ({memberCount ?? 0} campers)</li>
                <li>Shelter assignments, shifts, dues status</li>
                <li>Emergency contacts and ticket info</li>
              </ul>
            </div>
            <SyncCamperInfoButton />
          </div>
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        {/* Master Packet */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Package className="h-5 w-5 text-info" />
              Master Packet
            </h2>
            <p className="text-base-content/60 text-sm">Roster with emergency contacts</p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Member roster ({memberCount ?? 0} members)</li>
                <li>Emergency contacts</li>
              </ul>
            </div>
            {portalExportUrl ? (
              <Link href={portalExportUrl} className="btn btn-primary">
                Download CSV
              </Link>
            ) : (
              <ExportButtons label="Download CSV" actions={{ exportAction: exportMasterPacket }} />
            )}
          </div>
        </div>

        {/* Kitchen Packet */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <ChefHat className="h-5 w-5 text-warning" />
              Kitchen Packet
            </h2>
            <p className="text-base-content/60 text-sm">Daily headcount matrix and dietary reports</p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Daily headcount by meal</li>
                <li>Dietary restrictions summary</li>
                <li>Menu items ({menuCount ?? 0} items)</li>
              </ul>
            </div>
            {portalExportUrl ? (
              <Link href={portalExportUrl} className="btn btn-primary">
                Download CSV
              </Link>
            ) : (
              <ExportButtons label="Download CSV" actions={{ exportAction: exportKitchenPacket }} />
            )}
          </div>
        </div>

        {/* Infrastructure Packet */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Zap className="h-5 w-5 text-success" />
              Infrastructure Packet
            </h2>
            <p className="text-base-content/60 text-sm">Power grid load sheets and shelter/RV maps</p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Shelter list ({shelterCount ?? 0} shelters)</li>
                <li>RV power requirements</li>
              </ul>
            </div>
            {portalExportUrl ? (
              <Link href={portalExportUrl} className="btn btn-primary">
                Download CSV
              </Link>
            ) : (
              <ExportButtons label="Download CSV" actions={{ exportAction: exportInfrastructurePacket }} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
