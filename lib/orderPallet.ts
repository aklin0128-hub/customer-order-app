import { isPackChoiceMode, parseBoxesPerCase, resolveOrderUnitsMode } from "./orderUnit";

export type PalletCatalogLookup = (sku: string) =>
  | { um?: string; orderUnits?: string; size?: string; boxesPerCase?: number; palletSize?: string }
  | undefined;

/** Pallet qty (PQ): cases, bags, or other sell units on one pallet. */
export function parsePalletQty(value?: string | number): number {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  const fromNumber = Number(text);
  if (Number.isInteger(fromNumber) && fromNumber >= 2 && fromNumber <= 2000) return fromNumber;
  const digits = text.match(/(\d{1,4})/);
  if (!digits) return 0;
  const n = Number(digits[1]);
  if (Number.isInteger(n) && n >= 2 && n <= 2000) return n;
  return 0;
}

function lineQty(value?: string): number {
  const n = Number(String(value || "").replace(/[^0-9]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** How many pallets this line uses. Null when PQ is missing. */
export function linePalletFraction(
  line: { sku: string; qty: string },
  item?: { um?: string; orderUnits?: string; size?: string; boxesPerCase?: number; palletSize?: string }
): number | null {
  const pq = parsePalletQty(item?.palletSize);
  const qty = lineQty(line.qty);
  if (pq < 2 || qty <= 0) return pq < 2 ? null : 0;
  const mode = resolveOrderUnitsMode(item);
  const pack = parseBoxesPerCase(item?.size, item?.boxesPerCase);
  const sellUnits = isPackChoiceMode(mode) && pack >= 2 ? qty / pack : qty;
  return sellUnits / pq;
}

export function estimateOrderPallets(
  lines: Array<{ sku: string; qty: string }>,
  lookup: PalletCatalogLookup
) {
  let pallets = 0;
  let coveredLines = 0;
  let missingLines = 0;
  for (const line of lines) {
    const sku = String(line.sku || "")
      .trim()
      .toUpperCase();
    const fraction = linePalletFraction(line, lookup(sku));
    if (fraction == null) {
      if (lineQty(line.qty) > 0) missingLines += 1;
      continue;
    }
    coveredLines += 1;
    pallets += fraction;
  }
  return { pallets, coveredLines, missingLines };
}

export function formatPalletEstimate(pallets: number): string {
  if (!Number.isFinite(pallets) || pallets <= 0) return "";
  const rounded = Math.round(pallets * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `~${text} PL`;
}
