import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

test("deposit slip stays on /payment and sales credit request lives on /credit", () => {
  const nextConfig = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
  const paymentPage = readFileSync(new URL("../../app/payment/page.tsx", import.meta.url), "utf8");
  const creditPage = readFileSync(new URL("../../app/credit/page.tsx", import.meta.url), "utf8");

  assert.doesNotMatch(nextConfig, /source:\s*"\/credit"/);
  assert.match(paymentPage, /admin password to open \/payment/);
  assert.match(creditPage, /admin password to open \/credit/);
  assert.match(creditPage, /Sales Credit Request/);
  const creditClient = readFileSync(new URL("../../app/credit/CreditRequestClient.tsx", import.meta.url), "utf8");
  assert.match(creditClient, /\/api\/customer-profile\?accountNo=/);
  assert.match(creditClient, /setCustomerName\(String\(data\.storeName/);
  assert.match(creditClient, /SALES_CREDIT_EMAIL/);
  assert.match(creditClient, /className="scr-memo"/);
  assert.match(creditClient, /isSalesCreditAmountInput/);
  assert.match(creditClient, /salesCreditRequestPdfFileName\(customerNo\)/);
  assert.match(creditClient, /setDateOfRequest\(salesCreditTodayIso\(\)\)/);
  assert.match(creditClient, /\/api\/credit\/latest-invoice\?accountNo=/);
  assert.equal(existsSync(new URL("../../app/api/credit/latest-invoice/route.ts", import.meta.url)), true);
  assert.match(readFileSync(new URL("./salesCreditRequest.ts", import.meta.url), "utf8"), /ELIN@RHEEBROS\.COM/);
  assert.equal(existsSync(new URL("../../app/credit/CreditRequestClient.tsx", import.meta.url)), true);
});
