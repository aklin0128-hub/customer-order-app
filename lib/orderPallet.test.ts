import assert from "node:assert/strict";
import test from "node:test";

import {
  estimateOrderPallets,
  formatPalletEstimate,
  linePalletFraction,
  parsePalletQty,
} from "./orderPallet";

test("parsePalletQty reads PQ numbers", () => {
  assert.equal(parsePalletQty("56"), 56);
  assert.equal(parsePalletQty("150"), 150);
  assert.equal(parsePalletQty("56 CS"), 56);
  assert.equal(parsePalletQty(1), 0);
  assert.equal(parsePalletQty(""), 0);
});

test("CS and BG qty divide by pallet size", () => {
  assert.equal(linePalletFraction({ sku: "00002D", qty: "56" }, { um: "BG", palletSize: "56" }), 1);
  assert.equal(linePalletFraction({ sku: "00003D", qty: "28" }, { um: "CS", palletSize: "56" }), 0.5);
});

test("BX pack qty converts boxes to cases before PQ", () => {
  const item = { um: "BX", size: "10X40X2.11 OZ", palletSize: "50" };
  assert.equal(linePalletFraction({ sku: "02042K", qty: "100" }, item), 0.2);
});

test("missing PQ is omitted from the cart total", () => {
  const est = estimateOrderPallets(
    [
      { sku: "00002D", qty: "56" },
      { sku: "NO-PL", qty: "10" },
    ],
    (sku) => (sku === "00002D" ? { um: "BG", palletSize: "56" } : { um: "CS" })
  );
  assert.equal(est.pallets, 1);
  assert.equal(est.coveredLines, 1);
  assert.equal(est.missingLines, 1);
});

test("formatPalletEstimate is a short PL label", () => {
  assert.equal(formatPalletEstimate(1), "~1 PL");
  assert.equal(formatPalletEstimate(2.41), "~2.4 PL");
  assert.equal(formatPalletEstimate(0), "");
});
