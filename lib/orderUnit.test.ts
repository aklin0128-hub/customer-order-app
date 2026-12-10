import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  attachSellUnits,
  defaultSellUnit,
  isPackChoiceMode,
  parseBoxesPerCase,
  resolveOrderUnitsMode,
  resolveSellUnit,
  splitBoxCaseQty,
} from "./orderUnit";

const here = dirname(fileURLToPath(import.meta.url));

test("BX catalog items default to Case or Box, CS stays case-only, EA is each, BG is BG", () => {
  assert.equal(resolveOrderUnitsMode({ um: "BX" }), "both");
  assert.equal(defaultSellUnit({ um: "BX" }), "BX");
  assert.equal(resolveOrderUnitsMode({ um: "CS" }), "cs");
  assert.equal(defaultSellUnit({ um: "CS" }), "CS");
  assert.equal(resolveOrderUnitsMode({ um: "EA" }), "ea");
  assert.equal(defaultSellUnit({ um: "EA" }), "EA");
  assert.equal(resolveOrderUnitsMode({ um: "BG" }), "bg");
  assert.equal(defaultSellUnit({ um: "BG" }), "BG");
  assert.equal(isPackChoiceMode("bg"), false);
  assert.equal(resolveOrderUnitsMode({ um: "BX", orderUnits: "bx" }), "bx");
  assert.equal(resolveOrderUnitsMode({ um: "CS", orderUnits: "both" }), "both");
  assert.equal(resolveOrderUnitsMode({ um: "CS", orderUnits: "ea" }), "ea");
});

test("saved unit is kept only when the SKU allows it", () => {
  assert.equal(resolveSellUnit({ um: "BX" }, "CS"), "CS");
  assert.equal(resolveSellUnit({ um: "CS" }, "BX"), "CS");
  assert.equal(resolveSellUnit({ um: "CS", orderUnits: "both" }, "BX"), "BX");
});

test("attachSellUnits writes UM on catalog lines only", () => {
  const lines = attachSellUnits(
    [
      { sku: "02042K", qty: "2" },
      { sku: "00003D", qty: "1" },
      { sku: "00002D", qty: "1" },
      { sku: "A1", qty: "1", ndh: true },
    ],
    { "00003D": "BX" },
    (sku) => (sku === "02042K" ? { um: "BX" } : sku === "00002D" ? { um: "BG" } : { um: "CS" })
  );
  assert.equal(lines[0].um, "BX");
  assert.equal(lines[1].um, "CS");
  assert.equal(lines[2].um, "BG");
  assert.equal(lines[3].um, undefined);
});

test("size 6X10X7.8 OZ means 6 boxes per case", () => {
  assert.equal(parseBoxesPerCase("6X10X7.8 OZ"), 6);
  assert.equal(parseBoxesPerCase("10X40X2.11 OZ"), 10);
  assert.equal(parseBoxesPerCase("6X3.3 LB"), 6);
  assert.equal(parseBoxesPerCase("CS"), 0);
  assert.equal(parseBoxesPerCase("6X10X7.8 OZ", 10), 10);
  assert.equal(parseBoxesPerCase("", 5), 5);
  assert.equal(parseBoxesPerCase("", 50), 50);
  assert.equal(parseBoxesPerCase("36 PC"), 36);
  assert.equal(parseBoxesPerCase("30X1.69 OZ"), 30);
  assert.deepEqual(splitBoxCaseQty(13, 6), { cases: 2, boxes: 1, total: 13 });
});

test("order UI puts Case/Box/Each beside the qty number", () => {
  const card = readFileSync(join(here, "../app/order/components/CatalogQtyCard.tsx"), "utf8");
  const products = readFileSync(join(here, "../app/admin/products/page.tsx"), "utf8");
  const email = readFileSync(join(here, "./orderSubmitEmail.ts"), "utf8");
  const copy = readFileSync(join(here, "../app/order/orderCopy.ts"), "utf8");
  assert.match(card, /catalog-qty-card-qty-mid/);
  assert.match(card, /catalog-qty-dual/);
  assert.match(card, /dualInnerLabel/);
  assert.match(card, /onBoxesPerCaseChange/);
  assert.match(card, /catalog-qty-card-unit-beside/);
  assert.match(card, /cycleSellUnit/);
  assert.match(card, /unitEachLabel/);
  assert.match(products, /orderUnits/);
  assert.match(products, /Each only/);
  assert.match(email, /item\.um/);
  assert.match(copy, /unitEach:/);
  assert.match(copy, /unitBag:\s*"BG"/);
  const css = readFileSync(join(here, "../app/order/order.css"), "utf8");
  assert.match(css, /grid-template-columns:\s*32px 3\.6em/);
  assert.match(css, /catalog-qty-card-unit-beside \{[\s\S]*?width:\s*3\.6em/);
});
