import "@/lib/invoice/registerPdfNodePolyfills";

import { Buffer } from "node:buffer";
import { NextResponse } from "next/server";
import { ingestInvoiceFile } from "@/lib/invoice/ingestInvoiceFile";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "536678";

function checkAdmin(req: Request) {
  return (req.headers.get("x-admin-password") || "") === ADMIN_PASSWORD;
}

export async function POST(req: Request) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const accountOverride = String(formData.get("accountNo") || "")
      .trim()
      .toUpperCase();
    const storeName = String(formData.get("storeName") || "").trim();
    const applyRaw = String(formData.get("applyHistory") ?? "true").toLowerCase();
    const applyToHistory = applyRaw !== "false" && applyRaw !== "0";

    if (!file?.size) {
      return NextResponse.json({ error: "Missing invoice file." }, { status: 400 });
    }

    const mime = file.type || "application/octet-stream";
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await ingestInvoiceFile({
      buffer,
      mime,
      accountOverride,
      storeName,
      applyToHistory,
      sourceNote: "Source: invoice upload",
    });

    return NextResponse.json(result);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to process invoice.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
