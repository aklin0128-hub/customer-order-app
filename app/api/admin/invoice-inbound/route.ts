import { NextResponse } from "next/server";
import { invoiceInboundAddress } from "@/lib/invoice/inboundInvoiceEmail";

export const dynamic = "force-dynamic";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "536678";

function checkAdmin(req: Request) {
  return (req.headers.get("x-admin-password") || "") === ADMIN_PASSWORD;
}

export async function GET(req: Request) {
  if (!checkAdmin(req)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  const configured = Boolean(
    String(process.env.RESEND_API_KEY || "").trim() && String(process.env.RESEND_WEBHOOK_SECRET || "").trim()
  );
  return NextResponse.json({
    address: invoiceInboundAddress(),
    webhookPath: "/api/inbound/invoice-email",
    configured,
  });
}
