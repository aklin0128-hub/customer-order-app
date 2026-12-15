import "@/lib/invoice/registerPdfNodePolyfills";

import { NextResponse } from "next/server";
import { Resend } from "resend";
import {
  inboundEmailTargets,
  invoiceInboundAddress,
} from "@/lib/invoice/inboundInvoiceEmail";
import { ingestResendReceivedEmail } from "@/lib/invoice/ingestResendReceivedEmail";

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

  try {
    const result = await ingestResendReceivedEmail({
      apiKey,
      emailId: String(event.data?.email_id || ""),
      from: event.data?.from,
      to: event.data?.to,
      receivedFor: event.data?.received_for,
      requireInboundRecipient: true,
    });
    if (!result.processed && result.ignored) {
      console.info("[inbound-invoice]", result.ignored, inboundEmailTargets(event).join(","));
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "ingest failed";
    const status = Number((err as { statusCode?: number })?.statusCode) || 500;
    console.error("[inbound-invoice]", message);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET() {
  return NextResponse.json({
    address: invoiceInboundAddress(),
    webhook: "/api/inbound/invoice-email",
  });
}
