import { invoiceCompareAccountsMatch } from "@/lib/invoiceCompareCsv";
import type { InvoiceImportRecord } from "@/lib/invoice/invoiceImportRecord";

export type LatestAccountInvoice = {
  invoiceNo: string;
  invoiceDate: string;
  accountNo: string;
};

function parseInvoiceDay(value: unknown) {
  const text = String(value || "").trim();
  if (!text) return null;

  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (us) {
    const y = Number(us[3].length === 2 ? `20${us[3]}` : us[3]);
    const m = Number(us[1]) - 1;
    const d = Number(us[2]);
    const date = new Date(Date.UTC(y, m, d, 12));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const date = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), 12));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function salesCreditInvoiceDateInput(raw: string) {
  const parsed = parseInvoiceDay(raw);
  return parsed ? parsed.toISOString().slice(0, 10) : "";
}

function recencyMs(row: Pick<InvoiceImportRecord, "invoiceDate" | "uploadedAt">) {
  const effective = parseInvoiceDay(row.invoiceDate) || parseInvoiceDay(row.uploadedAt);
  const uploaded = parseInvoiceDay(row.uploadedAt)?.getTime() ?? 0;
  return {
    effective: effective?.getTime() ?? 0,
    uploaded,
  };
}

/** Newest uploaded invoice for this customer (invoice date, else upload time). */
export function pickLatestInvoiceForAccount(
  imports: Array<
    Pick<InvoiceImportRecord, "id" | "accountNo" | "invoiceNo" | "invoiceDate" | "uploadedAt">
  >,
  accountNo: string
): LatestAccountInvoice | null {
  const acct = String(accountNo || "").trim();
  if (!acct || !Array.isArray(imports)) return null;

  const matched = imports.filter((row) => invoiceCompareAccountsMatch(String(row.accountNo || ""), acct));
  if (!matched.length) return null;

  matched.sort((left, right) => {
    const a = recencyMs(left);
    const b = recencyMs(right);
    if (a.effective !== b.effective) return b.effective - a.effective;
    if (a.uploaded !== b.uploaded) return b.uploaded - a.uploaded;
    return String(right.id || "").localeCompare(String(left.id || ""));
  });

  const newest = matched[0];
  if (!newest) return null;

  const dateRaw = String(newest.invoiceDate || "").trim() || String(newest.uploadedAt || "").trim();
  return {
    accountNo: String(newest.accountNo || "").trim().toUpperCase(),
    invoiceNo: String(newest.invoiceNo || "").trim(),
    invoiceDate: salesCreditInvoiceDateInput(dateRaw),
  };
}
