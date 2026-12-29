import { NextResponse } from "next/server";

import { pickLatestInvoiceForAccount } from "@/lib/credit/latestAccountInvoice";
import { requireCredit } from "@/lib/creditAuth";
import { normalizeAccountNo } from "@/lib/customers";
import { loadInvoiceImportSummaries } from "@/lib/invoice/invoiceImportStore";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireCredit(req);
  if (denied) return denied;

  try {
    const url = new URL(req.url);
    const accountNo = normalizeAccountNo(url.searchParams.get("accountNo") || "");
    if (!accountNo) {
      return NextResponse.json({ error: "Account number is required." }, { status: 400 });
    }

    const latest = pickLatestInvoiceForAccount(await loadInvoiceImportSummaries(), accountNo);
    return NextResponse.json({
      success: true,
      accountNo,
      invoiceNo: latest?.invoiceNo || "",
      invoiceDate: latest?.invoiceDate || "",
      found: Boolean(latest),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to load latest invoice.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
