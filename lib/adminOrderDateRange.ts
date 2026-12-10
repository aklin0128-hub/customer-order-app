const ORDER_TZ = "America/New_York";

export function formatOrderDay(d: Date, timeZone = ORDER_TZ) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function parseYmd(value: string) {
  const text = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  return text;
}

export function orderCreatedDay(createdAt: string, timeZone = ORDER_TZ) {
  const raw = String(createdAt || "").trim();
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return parseYmd(raw.slice(0, 10));
  }
  return formatOrderDay(d, timeZone);
}

export function orderInDateRange(createdAt: string, from?: string, to?: string) {
  const fromDay = parseYmd(from || "");
  const toDay = parseYmd(to || "");
  if (!fromDay && !toDay) return true;
  const day = orderCreatedDay(createdAt);
  if (!day) return false;
  if (fromDay && day < fromDay) return false;
  if (toDay && day > toDay) return false;
  return true;
}

/** Monday–Sunday week containing `now`, in America/New_York. */
export function thisWeekOrderRange(now = new Date(), timeZone = ORDER_TZ) {
  const today = formatOrderDay(now, timeZone);
  const [y, m, d] = today.split("-").map(Number);
  const noon = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12));
  const weekday = noon.getUTCDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
  const monday = new Date(noon);
  monday.setUTCDate(monday.getUTCDate() + mondayOffset);
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  return {
    from: monday.toISOString().slice(0, 10),
    to: sunday.toISOString().slice(0, 10),
  };
}

export function todayOrderRange(now = new Date(), timeZone = ORDER_TZ) {
  const day = formatOrderDay(now, timeZone);
  return { from: day, to: day };
}
