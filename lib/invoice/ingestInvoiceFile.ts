import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { put } from "@vercel/blob";
import { resolveInvoiceLineSku } from "@/lib/invoice/catalogSku";
import { extractInvoiceText } from "@/lib/invoice/extractText";
import {
  type InvoiceImportRecord,
  type InvoiceLineWithCatalog,
} from "@/lib/invoice/invoiceImportRecord";
import { compactInvoiceLines } from "@/lib/invoice/invoiceImportCompact";
import { prependInvoiceImport } from "@/lib/invoice/invoiceImportStore";
import { resolveInvoiceCaseUnitPrice } from "@/lib/invoice/invoiceCaseUnitPrice";
import { parseInvoiceText } from "@/lib/invoice/parseInvoiceText";
import { bustAnalyticsCache } from "@/lib/analyticsCache";
import { refreshInvoiceLatestPricesCache } from "@/lib/invoiceLatestPrices";
import { findDuplicateInvoiceImport, formatDuplicateSkipMessage } from "@/lib/invoiceDedup";
import { prependOrderHistory } from "@/lib/orderHistory";
import { incrementPromotionSoldFromInvoice } from "@/lib/promotions";
import { guessRegionFromText } from "@/lib/regionGuess";
import { mergeRecentItems } from "@/lib/recentItems";

export function extFromInvoiceMime(mime: string) {
  const m = mime.split(";")[0]!.toLowerCase().trim();
  if (m === "application/pdf") return "pdf";
  if (m === "image/png") return "png";
  if (m === "image/jpeg" || m === "image/jpg") return "jpg";
  if (m === "image/webp") return "webp";
  if (m === "image/tiff") return "tiff";
  if (m === "image/gif") return "gif";
  return "bin";
}

export type IngestInvoiceResult =
  | {
      success: true;
      skipped: true;
      reason: "duplicate";
      message: string;
      accountNo: string;
      invoiceNo: string | null;
      invoiceDate: string | null;
      parsedTextChars: number;
      unknownSkus: string[];
      duplicateWarning: NonNullable<Awaited<ReturnType<typeof findDuplicateInvoiceImport>>>;
    }
  | {
      success: true;
      skipped?: false;
      record: InvoiceImportRecord;
      parsedTextChars: number;
      unknownSkus: string[];
      suggestedRegion: string | null;
    };

export async function ingestInvoiceFile(opts: {
  buffer: Buffer;
  mime: string;
  accountOverride?: string;
  storeName?: string;
  applyToHistory?: boolean;
  sourceNote?: string;
}): Promise<IngestInvoiceResult> {
  const mime = opts.mime || "application/octet-stream";
  const applyToHistory = opts.applyToHistory !== false;
  const storeName = String(opts.storeName || "").trim();
  const sourceNote = String(opts.sourceNote || "Source: invoice upload").trim();

  const { text, method } = await extractInvoiceText(opts.buffer, mime);
  const parsed = parseInvoiceText(text);
  const accountNo = String(opts.accountOverride || parsed.accountNo || "")
    .trim()
    .toUpperCase();

  const duplicate = accountNo
    ? await findDuplicateInvoiceImport({
        accountNo,
        invoiceNo: parsed.invoiceNo,
        invoiceDate: parsed.invoiceDate,
      })
    : null;

  if (duplicate) {
    return {
      success: true,
      skipped: true,
      reason: "duplicate",
      message: formatDuplicateSkipMessage({
        accountNo,
        invoiceNo: parsed.invoiceNo,
        invoiceDate: parsed.invoiceDate,
        existing: duplicate,
      }),
      accountNo,
      invoiceNo: parsed.invoiceNo,
      invoiceDate: parsed.invoiceDate,
      parsedTextChars: text.length,
      unknownSkus: [],
      duplicateWarning: duplicate,
    };
  }

  const linesWithFlags: InvoiceLineWithCatalog[] = await Promise.all(
    parsed.lines.map(async (line) => {
      const resolved = await resolveInvoiceLineSku(line.sku);
      return {
        ...line,
        sku: resolved.sku,
        inCatalog: resolved.inCatalog,
      };
    })
  );

  const unknownSkus = linesWithFlags.filter((l) => !l.inCatalog).map((l) => l.sku);

  const id = randomUUID();
  const ext = extFromInvoiceMime(mime);
  const acctSlug = accountNo || "UNKNOWN";
  const blob = await put(`invoices/${acctSlug}-${id}.${ext}`, opts.buffer, {
    access: "private",
    addRandomSuffix: false,
    contentType: mime,
  });

  let appliedToHistory = false;

  if (applyToHistory && linesWithFlags.length > 0 && accountNo) {
    const itemsForHistory = linesWithFlags.map((l) => {
      const unitPrice = resolveInvoiceCaseUnitPrice({
        qty: l.qty,
        unitPrice: l.unitPrice,
        lineTotal: l.lineTotal,
      });
      return {
        sku: l.sku,
        qty: String(l.qty),
        ...(typeof unitPrice === "number" && unitPrice > 0 ? { unitPrice } : {}),
      };
    });

    await mergeRecentItems(accountNo, itemsForHistory);

    const orderRefSafe = parsed.invoiceNo
      ? `INV-${String(parsed.invoiceNo).replace(/[^\w\-]+/g, "_")}`
      : `INV-${id.slice(0, 8)}`;

    await prependOrderHistory({
      accountNo,
      storeName: storeName || "(Invoice import)",
      orderRef: orderRefSafe.slice(0, 80),
      items: itemsForHistory,
      note: [
        parsed.supplierOrderNo ? `Vendor order ${parsed.supplierOrderNo}` : null,
        parsed.invoiceDate ? `Invoice date ${parsed.invoiceDate}` : null,
        sourceNote,
      ]
        .filter(Boolean)
        .join(" · "),
      phone: "",
      createdAt: new Date().toISOString(),
      source: "invoice_upload",
      invoiceBlobUrl: blob.url,
    });

    appliedToHistory = true;
  }

  if (linesWithFlags.length > 0) {
    const promoItems = linesWithFlags
      .map((line) => ({
        sku: line.sku,
        qty: Number(line.qty) || 0,
      }))
      .filter((line) => line.sku && line.qty > 0);
    if (promoItems.length > 0) {
      await incrementPromotionSoldFromInvoice(
        promoItems,
        parsed.invoiceDate || new Date().toISOString()
      );
    }
  }

  const record: InvoiceImportRecord = {
    id,
    uploadedAt: new Date().toISOString(),
    accountNo,
    invoiceNo: parsed.invoiceNo,
    supplierOrderNo: parsed.supplierOrderNo,
    invoiceDate: parsed.invoiceDate,
    blobUrl: blob.url,
    blobPathname: blob.pathname,
    mimeType: mime,
    extractMethod: method,
    lineCount: linesWithFlags.length,
    lines: compactInvoiceLines(linesWithFlags),
    unknownSkus,
    warnings: [...parsed.warnings],
    appliedToHistory,
  };

  if (!accountNo) {
    record.warnings.unshift("No customer account resolved — skipped updating order history / recent items.");
  } else if (linesWithFlags.length === 0) {
    record.warnings.unshift("Parsed zero lines — history not updated.");
  } else if (!applyToHistory) {
    record.warnings.push("Applied to history skipped (unchecked in form).");
  }

  await prependInvoiceImport(record);
  bustAnalyticsCache();
  await refreshInvoiceLatestPricesCache();

  const suggestedRegion = guessRegionFromText(
    [storeName, parsed.accountNo, accountNo].filter(Boolean).join(" ")
  );

  return {
    success: true,
    record,
    parsedTextChars: text.length,
    unknownSkus,
    suggestedRegion: suggestedRegion || null,
  };
}
