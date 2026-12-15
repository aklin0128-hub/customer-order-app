export const DEFAULT_INVOICE_INBOUND_EMAIL = "invoices@inbound.rhorder.online";

export function invoiceInboundAddress() {
  return String(process.env.INVOICE_INBOUND_EMAIL || DEFAULT_INVOICE_INBOUND_EMAIL)
    .trim()
    .toLowerCase();
}

export function normalizeEmailAddress(value: string) {
  const raw = String(value || "").trim().toLowerCase();
  const angle = raw.match(/<([^>]+)>/);
  return (angle ? angle[1] : raw).trim();
}

/** Allow invoices@host and invoices+tag@host. */
export function isInvoiceInboundRecipient(addresses: string[] | undefined, inbound = invoiceInboundAddress()) {
  const want = normalizeEmailAddress(inbound);
  if (!want.includes("@")) return false;
  const [wantUser, wantHost] = want.split("@");
  const local = String(wantUser || "").split("+")[0];
  return (addresses || []).some((addr) => {
    const got = normalizeEmailAddress(addr);
    if (got === want) return true;
    const [user, host] = got.split("@");
    return String(host || "") === wantHost && String(user || "").split("+")[0] === local;
  });
}

export function isInvoicePdfAttachment(att: {
  filename?: string | null;
  content_type?: string | null;
  content_disposition?: string | null;
  size?: number;
}) {
  const name = String(att.filename || "").trim().toLowerCase();
  const type = String(att.content_type || "").toLowerCase();
  const disp = String(att.content_disposition || "").toLowerCase();
  const size = Number(att.size) || 0;
  if (size > 0 && size < 8_000) return false;
  if (disp === "inline" && !name.endsWith(".pdf") && !type.includes("pdf")) return false;
  return type.includes("pdf") || name.endsWith(".pdf");
}

export type InboundEmailReceivedEvent = {
  type?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    received_for?: string[];
    subject?: string;
    attachments?: Array<{
      id?: string;
      filename?: string | null;
      content_type?: string | null;
      content_disposition?: string | null;
      size?: number;
    }>;
  };
};

export function inboundEmailTargets(event: InboundEmailReceivedEvent) {
  const data = event.data || {};
  return [...(data.to || []), ...(data.received_for || [])];
}
