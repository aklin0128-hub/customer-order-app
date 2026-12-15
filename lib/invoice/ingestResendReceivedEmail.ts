import { Buffer } from "node:buffer";
import { Resend } from "resend";
import { ingestInvoiceFile } from "@/lib/invoice/ingestInvoiceFile";
import {
  inboundEmailTargets,
  isInvoiceInboundRecipient,
  isInvoicePdfAttachment,
  normalizeEmailAddress,
  type InboundEmailReceivedEvent,
} from "@/lib/invoice/inboundInvoiceEmail";

export type IngestReceivedResult = {
  filename?: string | null;
  skipped?: boolean;
  accountNo?: string;
  invoiceNo?: string | null;
  error?: string;
};

export function resendApiKeyRestriction(error: { name?: string; message?: string; statusCode?: number } | null | undefined) {
  const name = String(error?.name || "");
  const message = String(error?.message || "");
  if (name === "restricted_api_key" || /restricted to only send/i.test(message)) {
    return "send_only" as const;
  }
  return null;
}

export function ingestReceivedErrorMessage(error: { name?: string; message?: string; statusCode?: number } | null | undefined) {
  if (resendApiKeyRestriction(error) === "send_only") {
    return "RESEND_API_KEY can only send mail. Create a Full access key in Resend and replace it on Vercel.";
  }
  return error?.message || "Resend receiving API failed.";
}

export async function probeResendReceivingAccess(apiKey: string) {
  const resend = new Resend(apiKey);
  const { error } = await resend.emails.receiving.list({ limit: 1 });
  if (!error) return { receivingAccess: "ok" as const };
  if (resendApiKeyRestriction(error) === "send_only") return { receivingAccess: "send_only" as const };
  return { receivingAccess: "error" as const, receivingError: error.message };
}

export async function ingestResendReceivedEmail(opts: {
  apiKey: string;
  emailId: string;
  from?: string;
  to?: string[];
  receivedFor?: string[];
  requireInboundRecipient?: boolean;
}): Promise<{
  ignored?: string;
  processed: number;
  results: IngestReceivedResult[];
}> {
  const emailId = String(opts.emailId || "").trim();
  if (!emailId) return { ignored: "missing_email_id", processed: 0, results: [] };

  if (opts.requireInboundRecipient !== false) {
    const event: InboundEmailReceivedEvent = {
      data: { to: opts.to, received_for: opts.receivedFor },
    };
    const targets = inboundEmailTargets(event);
    if (targets.length && !isInvoiceInboundRecipient(targets)) {
      return { ignored: "wrong_recipient", processed: 0, results: [] };
    }
  }

  const resend = new Resend(opts.apiKey);
  const { data: attachments, error } = await resend.emails.receiving.attachments.list({ emailId });
  if (error) {
    throw Object.assign(new Error(ingestReceivedErrorMessage(error)), {
      statusCode: resendApiKeyRestriction(error) === "send_only" ? 503 : Number(error.statusCode) || 500,
    });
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
    return { ignored: "no_pdf", processed: 0, results: [] };
  }

  const from = normalizeEmailAddress(String(opts.from || ""));
  const results: IngestReceivedResult[] = [];
  for (const att of pdfs) {
    if (!att.download_url) {
      results.push({ filename: att.filename, error: "missing download_url" });
      continue;
    }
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

  return { processed: results.length, results };
}
