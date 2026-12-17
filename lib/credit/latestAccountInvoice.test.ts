import assert from "node:assert/strict";
import test from "node:test";

import { pickLatestInvoiceForAccount, salesCreditInvoiceDateInput } from "./latestAccountInvoice";

test("salesCreditInvoiceDateInput normalizes invoice dates for the date picker", () => {
  assert.equal(salesCreditInvoiceDateInput("11/13/2026"), "2026-11-13");
  assert.equal(salesCreditInvoiceDateInput("2026-03-01"), "2026-03-01");
  assert.equal(salesCreditInvoiceDateInput(""), "");
});

test("pickLatestInvoiceForAccount uses the newest invoice for the customer", () => {
  const latest = pickLatestInvoiceForAccount(
    [
      {
        id: "old",
        accountNo: "FL168",
        invoiceNo: "PSI-100",
        invoiceDate: "1/10/2026",
        uploadedAt: "2026-02-01T12:00:00.000Z",
      },
      {
        id: "new",
        accountNo: "fl0168",
        invoiceNo: "PSI-200",
        invoiceDate: "3/15/2026",
        uploadedAt: "2026-01-01T12:00:00.000Z",
      },
      {
        id: "other",
        accountNo: "FL999",
        invoiceNo: "PSI-999",
        invoiceDate: "12/1/2026",
        uploadedAt: "2026-12-01T12:00:00.000Z",
      },
    ],
    "FL168"
  );
  assert.deepEqual(latest, {
    accountNo: "FL0168",
    invoiceNo: "PSI-200",
    invoiceDate: "2026-03-15",
  });
});

test("pickLatestInvoiceForAccount returns null when the account has no invoices", () => {
  assert.equal(pickLatestInvoiceForAccount([], "FL168"), null);
});
