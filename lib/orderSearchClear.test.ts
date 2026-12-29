import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

test("order search boxes include a one-tap clear control", () => {
  const page = readFileSync(join(here, "../app/order/page.tsx"), "utf8");
  const css = readFileSync(join(here, "../app/order/order.css"), "utf8");
  const copy = readFileSync(join(here, "../app/order/orderCopy.ts"), "utf8");
  assert.match(page, /order-search-clear/);
  assert.match(page, /setCatalogSearch\(""\)/);
  assert.match(page, /setSkuInput\(""\)/);
  assert.match(css, /\.order-search-clear/);
  assert.match(copy, /clearSearch: "Clear search"/);
  assert.match(copy, /clearSearch: "清除搜索"/);
});

test("Hide leaves the catalog search row mounted", () => {
  const page = readFileSync(join(here, "../app/order/page.tsx"), "utf8");
  assert.match(page, /const showCatalogSearch = shopListSearchActive && !isMobileViewport/);
  assert.doesNotMatch(page, /shopListSearchActive && stickyPanelOpen && !isMobileViewport/);
});
