import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  orderCreatedDay,
  orderInDateRange,
  thisWeekOrderRange,
  todayOrderRange,
} from "./adminOrderDateRange";

test("thisWeekOrderRange is Monday through Sunday in America/New_York", () => {
  const wed = new Date("2026-12-02T18:00:00-05:00");
  assert.deepEqual(thisWeekOrderRange(wed), { from: "2026-11-30", to: "2026-12-06" });
  const sun = new Date("2026-12-06T22:00:00-05:00");
  assert.deepEqual(thisWeekOrderRange(sun), { from: "2026-11-30", to: "2026-12-06" });
  const mon = new Date("2026-11-30T08:00:00-05:00");
  assert.deepEqual(thisWeekOrderRange(mon), { from: "2026-11-30", to: "2026-12-06" });
});

test("orderInDateRange uses the New York calendar day", () => {
  assert.equal(orderCreatedDay("2026-12-02T02:30:00.000Z"), "2026-12-01");
  assert.equal(orderInDateRange("2026-12-02T02:30:00.000Z", "2026-12-01", "2026-12-01"), true);
  assert.equal(orderInDateRange("2026-12-02T02:30:00.000Z", "2026-12-02", "2026-12-02"), false);
  assert.equal(orderInDateRange("2026-12-02T16:00:00.000Z", "2026-12-02", "2026-12-02"), true);
  assert.equal(todayOrderRange(new Date("2026-12-02T16:00:00-05:00")).from, "2026-12-02");
});

test("admin orders page has This week and date range controls", () => {
  const page = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../app/admin/orders/page.tsx"), "utf8");
  const api = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../app/api/admin/orders/route.ts"), "utf8");
  assert.match(page, /This week/);
  assert.match(page, /params\.set\("from"/);
  assert.match(page, /type="date"/);
  assert.match(api, /orderInDateRange/);
});
