export function easternDateKeys(now = new Date(), count = 3) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);
  const get = type => Number(parts.find(part => part.type === type)?.value);
  const base = Date.UTC(get("year"), get("month") - 1, get("day"), 12);
  return Array.from({ length: count }, (_, offset) => {
    const date = new Date(base + offset * 86400000);
    return date.getUTCFullYear() +
      String(date.getUTCMonth() + 1).padStart(2, "0") +
      String(date.getUTCDate()).padStart(2, "0");
  });
}
