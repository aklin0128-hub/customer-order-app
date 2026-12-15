import "@/lib/invoice/registerPdfNodePolyfills";

import { Buffer } from "node:buffer";
import { NextResponse } from "next/server";
import { Resend } from "resend";
import { ingestInvoiceFile } from "@/lib/invoice/ingestInvoiceFile";
import {
  inboundEmailTargets,
  invoiceInboundAddress,
  isInvoiceInboundRecipient,
  isInvoicePdfAttachment,
  normalizeEmailAddress,
} from "@/lib/invoice/inboundInvoiceEmail";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

type ReceivedEvent = {
  type?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    received_for?: string[];
    subject?: string;
  };
};

export async function POST(req: Request) {
  const webhookSecret = String(process.env.RESEND_WEBHOOK_SECRET || "").trim();
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  if (!webhookSecret || !apiKey) {
    return NextResponse.json({ error: "Inbound email is not configured." }, { status: 503 });
  }

  const payload = await req.text();
  const resend = new Resend(apiKey);
  let event: ReceivedEvent;
  try {
    event = resend.webhooks.verify({
      payload,
      headers: {
        id: req.headers.get("svix-id") || "",
        timestamp: req.headers.get("svix-timestamp") || "",
        signature: req.headers.get("svix-signature") || "",
      },
      webhookSecret,
    }) as ReceivedEvent;
  } catch {
    return new NextResponse("Invalid webhook", { status: 400 });
  }

  if (event.type !== "email.received") {
    return NextResponse.json({ ok: true, ignored: event.type || "unknown" });
  }

  const emailId = String(event.data?.email_id || "").trim();
  if (!emailId) {
    return NextResponse.json({ ok: true, ignored: "missing_email_id" });
  }

  if (!isInvoiceInboundRecipient(inboundEmailTargets(event))) {
    return NextResponse.json({ ok: true, ignored: "wrong_recipient" });
  }

  const { data: attachments, error } = await resend.emails.receiving.attachments.list({
    emailId,
  });
  if (error) {
    const status = Number((error as { statusCode?: number }).statusCode) || 500;
    if (status === 403) return NextResponse.json({ ok: true, ignored: "quota" });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const pdfs = (attachments?.data || []).filter((att) =>
    isInvoicePdfAttachment({
      filename: att.filename,
      content_type: att.content_type,
      content_disposition: att.content_disposition,
      size: att.size,
    })
  );

  if (pdfs.length === 0) {
    return NextResponse.json({ ok: true, processed: 0, reason: "no_pdf" });
  }

  const from = normalizeEmailAddress(String(event.data?.from || ""));
  const results = [];
  for (const att of pdfs) {
    if (!att.download_url) continue;
    const fileRes = await fetch(att.download_url);
    if (!fileRes.ok) {
      results.push({ filename: att.filename, error: `download ${fileRes.status}` });
      continue;
    }
    const buffer = Buffer.from(await fileRes.arrayBuffer());
    try {
      const ingested = await ingestInvoiceFile({
        buffer,
        mime: att.content_type || "application/pdf",
        storeName: "(Email import)",
        applyToHistory: true,
        sourceNote: `Source: inbound email (${from || "unknown"})`,
      });
      results.push({
        filename: att.filename,
        skipped: ingested.skipped === true,
        accountNo: ingested.skipped ? ingested.accountNo : ingested.record.accountNo,
        invoiceNo: ingested.skipped ? ingested.invoiceNo : ingested.record.invoiceNo,
      });
    } catch (err) {
      results.push({
        filename: att.filename,
        error: err instanceof Error ? err.message : "ingest failed",
      });
    }
  }

  return NextResponse.json({ ok: true, processed: results.length, results });
}

export async function GET() {
  return NextResponse.json({
    address: invoiceInboundAddress(),
    webhook: "/api/inbound/invoice-email",
  });
}
