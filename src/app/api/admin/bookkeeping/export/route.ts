import { NextResponse } from "next/server";

import ExcelJS from "exceljs";

import { getYearExportData } from "@/app/(app)/(portal)/admin/bookkeeping/export-actions";
import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { logError } from "@/lib/errors/logger";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const hasFinance = await hasAdminRole("finance");
    if (!hasFinance) {
      return NextResponse.json({ error: "Finance role required" }, { status: 403 });
    }

    const { orgId } = await requireOrgContext();

    const url = new URL(request.url);
    const yearParam = url.searchParams.get("year");
    const year = yearParam && /^\d+$/.test(yearParam) ? Number(yearParam) : new Date().getFullYear();

    const tabs = await getYearExportData(orgId, year);

    // Build xlsx workbook
    const workbook = new ExcelJS.Workbook();

    for (const tab of tabs) {
      const sheet = workbook.addWorksheet(tab.name);

      // Add header row with bold styling
      const headerRow = sheet.addRow(tab.headers);
      headerRow.font = { bold: true };
      headerRow.eachCell((cell) => {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFE8E8E8" },
        };
      });

      // Add data rows
      for (const row of tab.rows) {
        sheet.addRow(row.map((v) => (v === null || v === undefined ? "" : v)));
      }

      // Auto-fit column widths (approximate based on content)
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
    if (err instanceof Error && err.name === "AuthError") {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    logError(err, { action: "bookkeeping/export" });
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
