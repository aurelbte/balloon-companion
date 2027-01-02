import type { TimeFormat } from "./unitPreferences.ts";

export type Period = "AM" | "PM";
const civilTime = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/;

export function clockParts(value: string) {
  const match = civilTime.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const period: Period = hour >= 12 ? "PM" : "AM";
  return { time: String(hour % 12 || 12).padStart(2, "0") + ":" + match[2] + (match[3] ?? ""), period };
}

export function toCivilTime(value: string, period: Period | ""): string {
  const parts = /^(0?[1-9]|1[0-2]):([0-5]\d)$/.exec(value);
  if (!parts || !period) return "";
  const hour = Number(parts[1]) % 12 + (period === "PM" ? 12 : 0);
  return String(hour).padStart(2, "0") + ":" + parts[2];
}

/** Display only. Never pass a duration or a raw aviation bulletin. */
export function formatClock(value: string, format: TimeFormat): string {
  if (format === "24h" || /\b(?:UTC|GMT)\b|\dZ\b|[+-]\d{2}:?\d{2}\b/i.test(value)) return value;
  return value.replace(/\b(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b(?!\s*(?:am|pm)\b)/gi, time => {
    const parts = clockParts(time)!;
    return parts.time + " " + parts.period;
  });
}

export function confirmedDepartureZone(siteZone: string | undefined, deviceZone: string, confirmation: string | null) {
  return siteZone || (confirmation === deviceZone ? deviceZone : undefined);
}
