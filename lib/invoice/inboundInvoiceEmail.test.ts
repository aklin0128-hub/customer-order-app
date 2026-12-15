import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_INVOICE_INBOUND_EMAIL,
  inboundEmailTargets,
  isInvoiceInboundRecipient,
  isInvoicePdfAttachment,
  normalizeEmailAddress,
} from "./inboundInvoiceEmail";

const here = dirname(fileURLToPath(import.meta.url));

test("inbound address matching allows plus tags", () => {
  assert.equal(normalizeEmailAddress("Name <Invoices@venooastoi.resend.app>"), "invoices@venooastoi.resend.app");
  assert.equal(isInvoiceInboundRecipient(["invoices@venooastoi.resend.app"], DEFAULT_INVOICE_INBOUND_EMAIL), true);
  assert.equal(isInvoiceInboundRecipient(["elin@venooastoi.resend.app"], DEFAULT_INVOICE_INBOUND_EMAIL), true);
  assert.equal(isInvoiceInboundRecipient(["orders@rhorder.online"], DEFAULT_INVOICE_INBOUND_EMAIL), false);
  assert.equal(
    isInvoiceInboundRecipient(["invoices+elin@inbound.rhorder.online"], "invoices@inbound.rhorder.online"),
    true
  );
});

test("only real PDF attachments are ingested", () => {
  assert.equal(
    isInvoicePdfAttachment({
      filename: "PSI-018609.pdf",
      content_type: "application/pdf",
      content_disposition: "attachment",
      size: 120_000,
    }),
    true
  );
  assert.equal(
    isInvoicePdfAttachment({
      filename: "logo.png",
      content_type: "image/png",
      content_disposition: "inline",
      size: 4096,
    }),
    false
  );
});

test("inbound webhook uses Resend receiving attachments and shared ingest", () => {
  const route = readFileSync(join(here, "../../app/api/inbound/invoice-email/route.ts"), "utf8");
  const admin = readFileSync(join(here, "../../app/admin/invoices/page.tsx"), "utf8");
  assert.match(route, /email\.received/);
  assert.match(route, /emails\.receiving\.attachments/);
  assert.match(route, /ingestInvoiceFile/);
  assert.match(route, /webhooks\.verify/);
  assert.match(admin, /Forward invoices/);
  assert.equal(inboundEmailTargets({ data: { to: ["a@x"], received_for: ["b@y"] } }).join(","), "a@x,b@y");
});
