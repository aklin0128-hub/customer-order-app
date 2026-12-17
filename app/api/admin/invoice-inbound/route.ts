import "@/lib/invoice/registerPdfNodePolyfills";

import { NextResponse } from "next/server";
import { invoiceInboundAddress } from "@/lib/invoice/inboundInvoiceEmail";
import {
  ingestResendReceivedEmail,
  probeResendReceivingAccess,
} from "@/lib/invoice/ingestResendReceivedEmail";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const runtime = "nodejs";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "536678";

function checkAdmin(req: Request) {
  return (req.headers.get("x-admin-password") || "") === ADMIN_PASSWORD;
}

export async function GET(req: Request) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  const webhookSecret = String(process.env.RESEND_WEBHOOK_SECRET || "").trim();
  const configured = Boolean(apiKey && webhookSecret);
  let receivingAccess: "ok" | "send_only" | "error" | "missing" = "missing";
  let receivingError: string | undefined;
  if (apiKey) {
    const probe = await probeResendReceivingAccess(apiKey);
    receivingAccess = probe.receivingAccess;
    receivingError = "receivingError" in probe ? probe.receivingError : undefined;
  }
  return NextResponse.json({
    address: invoiceInboundAddress(),
    webhookPath: "/api/inbound/invoice-email",
    webhookUrl: "https://order.rhorder.online/api/inbound/invoice-email",
    configured,
    receivingAccess,
    receivingError,
  });
}

export async function POST(req: Request) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) {
    return NextResponse.json({ error: "RESEND_API_KEY is not set." }, { status: 503 });
  }
  const body = (await req.json().catch(() => ({}))) as { emailId?: string };
  const emailId = String(body.emailId || "").trim();
  if (!emailId) {
    return NextResponse.json({ error: "Paste the Resend received email id." }, { status: 400 });
  }
  try {
    const result = await ingestResendReceivedEmail({
      apiKey,
      emailId,
      requireInboundRecipient: false,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Import failed.";
    const status = Number((err as { statusCode?: number })?.statusCode) || 500;
    return NextResponse.json({ error: message }, { status });
  }
}
