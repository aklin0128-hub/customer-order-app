export type SellUnit = "CS" | "BX" | "EA" | "BG";
export type OrderUnitsMode = "cs" | "bx" | "ea" | "bg" | "both";

export function isSellUnit(value?: string): value is SellUnit {
  const raw = String(value || "")
    .trim()
    .toUpperCase();
  return raw === "CS" || raw === "BX" || raw === "EA" || raw === "BG";
}

export function catalogUmCode(um?: string): SellUnit | "" {
  const raw = String(um || "")
    .trim()
    .toUpperCase();
  if (raw === "BX" || raw === "BOX") return "BX";
  if (raw === "EA" || raw === "EACH" || raw === "PC" || raw === "PCS") return "EA";
  if (raw === "BG" || raw === "BAG") return "BG";
  if (raw === "CS" || raw === "CASE") return "CS";
  return "";
}

export function parseOrderUnitsMode(value?: string): OrderUnitsMode | "" {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (raw === "cs" || raw === "bx" || raw === "ea" || raw === "bg" || raw === "both") return raw;
  return "";
}

/** BX catalog items default to Case or Box. EA stays each. BG (rice bags) stays bag. Others stay Case. */
export function resolveOrderUnitsMode(item?: { um?: string; orderUnits?: string }): OrderUnitsMode {
  const override = parseOrderUnitsMode(item?.orderUnits);
  if (override) return override;
  const um = catalogUmCode(item?.um);
  if (um === "BX") return "both";
  if (um === "EA") return "ea";
  if (um === "BG") return "bg";
  return "cs";
}

export function allowedSellUnits(mode: OrderUnitsMode): SellUnit[] {
  if (mode === "both") return ["CS", "BX"];
  if (mode === "bx") return ["BX"];
  if (mode === "ea") return ["EA"];
  if (mode === "bg") return ["BG"];
  return ["CS"];
}

export function dualInnerSellUnit(mode: OrderUnitsMode): SellUnit {
  if (mode === "ea") return "EA";
  if (mode === "bg") return "BG";
  return "BX";
}

export function isPackChoiceMode(mode: OrderUnitsMode): boolean {
  return mode === "both" || mode === "bx" || mode === "ea" || mode === "bg";
}

export function defaultSellUnit(item?: { um?: string; orderUnits?: string }): SellUnit {
  const mode = resolveOrderUnitsMode(item);
  if (mode === "bx") return "BX";
  if (mode === "ea") return "EA";
  if (mode === "bg") return "BG";
  if (mode === "cs") return "CS";
  return catalogUmCode(item?.um) === "BX" ? "BX" : "CS";
}

export function resolveSellUnit(
  item?: { um?: string; orderUnits?: string },
  saved?: string
): SellUnit {
  const mode = resolveOrderUnitsMode(item);
  const allowed = allowedSellUnits(mode);
  const picked = String(saved || "")
    .trim()
    .toUpperCase();
  if (isSellUnit(picked) && allowed.includes(picked)) {
    return picked;
  }
  return defaultSellUnit(item);
}

/** Inner units (box or each) in one case. Admin override wins; else Size like 6X10X… or 36 PC. */
export function parseBoxesPerCase(size?: string, override?: string | number): number {
  const fromOverride = Number(String(override ?? "").trim());
  if (Number.isInteger(fromOverride) && fromOverride >= 2 && fromOverride <= 200) return fromOverride;
  const text = String(size || "").trim();
  const pack = text.match(/^(\d+)\s*[xX×/]/) || text.match(/^(\d+)\s*(?:PC|PCS)\b/i);
  if (!pack) return 0;
  const n = Number(pack[1]);
  if (Number.isInteger(n) && n >= 2 && n <= 200) return n;
  return 0;
}

export function splitBoxCaseQty(qty: number, boxesPerCase: number) {
  const total = Math.max(0, Math.floor(Number(qty) || 0));
  if (boxesPerCase < 2) return { cases: 0, boxes: total, total };
  return {
    cases: Math.floor(total / boxesPerCase),
    boxes: total % boxesPerCase,
    total,
  };
}

export function cycleSellUnit(current: SellUnit, item?: { um?: string; orderUnits?: string }): SellUnit {
  const allowed = allowedSellUnits(resolveOrderUnitsMode(item));
  if (allowed.length < 2) return allowed[0] || current;
  const idx = allowed.indexOf(current);
  return allowed[(idx + 1) % allowed.length]!;
}

export function normalizeCatalogUnitMap(
  raw: Record<string, string> | null | undefined,
  qtyMap?: Record<string, string>
): Record<string, SellUnit> {
  const out: Record<string, SellUnit> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [sku, value] of Object.entries(raw)) {
    const key = String(sku || "")
      .trim()
      .toUpperCase();
    const unit = String(value || "")
      .trim()
      .toUpperCase();
    if (!key || !isSellUnit(unit)) continue;
    if (qtyMap && Number(String(qtyMap[key] || "").replace(/[^0-9]/g, "")) <= 0) continue;
    out[key] = unit;
  }
  return out;
}

export function attachSellUnits<
  T extends { sku: string; ndh?: boolean; nhItems?: boolean; um?: string },
>(
  lines: T[],
  unitMap: Record<string, string> | undefined,
  lookup: (sku: string) => { um?: string; orderUnits?: string } | undefined
): T[] {
  return lines.map((line) => {
    if (line.ndh || line.nhItems) return line;
    const sku = String(line.sku || "")
      .trim()
      .toUpperCase();
    const um = resolveSellUnit(lookup(sku), unitMap?.[sku]);
    return { ...line, um };
  });
}
