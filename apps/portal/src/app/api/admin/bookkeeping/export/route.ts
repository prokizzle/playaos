import { NextResponse } from "next/server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import ExcelJS from "exceljs";

import { getYearExportData } from "@/app/admin/bookkeeping/export-actions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const hasFinance = await hasAdminRole("finance");
    if (!hasFinance) {
      return NextResponse.json({ error: "Finance role required" }, { status: 403 });
    }

    const { orgId } = await requireAdminContext();

    const url = new URL(request.url);
    const yearParam = url.searchParams.get("year");
    if (!yearParam || !/^\d+$/.test(yearParam)) {
      return NextResponse.json({ error: "Valid year query parameter required" }, { status: 400 });
    }
    const year = Number(yearParam);

    const tabs = await getYearExportData(orgId, year);

    const workbook = new ExcelJS.Workbook();

    for (const tab of tabs) {
      const sheet = workbook.addWorksheet(tab.name);

      const headerRow = sheet.addRow(tab.headers);
      headerRow.font = { bold: true };
      headerRow.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFE8E8E8" },
        };
      });

      for (const row of tab.rows) {
        sheet.addRow(row.map((v) => (v === null || v === undefined ? "" : v)));
      }

      sheet.columns.forEach((col) => {
        let maxLen = 10;
        col.eachCell?.({ includeEmpty: false }, (cell) => {
          const len = String(cell.value ?? "").length;
          if (len > maxLen) maxLen = Math.min(len, 50);
        });
        col.width = maxLen + 2;
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();

    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="bookkeeping-${year}.xlsx"`,
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    if (err instanceof AuthError || (err instanceof Error && err.constructor.name === "AuthError")) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    logError(err, { action: "bookkeeping/export" });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
