export type SellUnit = "CS" | "BX";
export type OrderUnitsMode = "cs" | "bx" | "both";

export function catalogUmCode(um?: string): SellUnit | "" {
  const raw = String(um || "")
    .trim()
    .toUpperCase();
  if (raw === "BX" || raw === "BOX") return "BX";
  if (raw === "CS" || raw === "CASE") return "CS";
  return "";
}

export function parseOrderUnitsMode(value?: string): OrderUnitsMode | "" {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (raw === "cs" || raw === "bx" || raw === "both") return raw;
  return "";
}

/** BX catalog items default to Case or Box so guests can pick. Others stay Case. */
export function resolveOrderUnitsMode(item?: { um?: string; orderUnits?: string }): OrderUnitsMode {
  const override = parseOrderUnitsMode(item?.orderUnits);
  if (override) return override;
  if (catalogUmCode(item?.um) === "BX") return "both";
  return "cs";
}

export function allowedSellUnits(mode: OrderUnitsMode): SellUnit[] {
  if (mode === "both") return ["CS", "BX"];
  if (mode === "bx") return ["BX"];
  return ["CS"];
}

export function defaultSellUnit(item?: { um?: string; orderUnits?: string }): SellUnit {
  const mode = resolveOrderUnitsMode(item);
  if (mode === "bx") return "BX";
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
  if ((picked === "CS" || picked === "BX") && allowed.includes(picked)) return picked;
  return defaultSellUnit(item);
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
    if (!key || (unit !== "CS" && unit !== "BX")) continue;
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
