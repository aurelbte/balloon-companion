import type { MassUnit } from "./unitPreferences.ts";

const KG_PER_LB = 0.45359237;

export function massInUnit(kg: number, unit: MassUnit): number {
  return unit === "lb" ? kg / KG_PER_LB : kg;
}

export function kilogramsFromInput(value: string, unit: MassUnit): string {
  if (unit === "kg" || !value.trim()) return value;
  const pounds = Number(value.replace(",", "."));
  return Number.isFinite(pounds) ? String(pounds * KG_PER_LB) : value;
}

export function massInputValue(kg: string, unit: MassUnit): string {
  if (unit === "kg" || !kg.trim()) return kg;
  const value = Number(kg.replace(",", "."));
  return Number.isFinite(value) ? String(Number(massInUnit(value, unit).toFixed(4))) : kg;
}

export function formatMass(kg: number, unit: MassUnit, locale: string, digits = 2): string {
  const value = massInUnit(kg, unit);
  const number = value.toLocaleString(locale, { maximumFractionDigits: digits });
  // A non-zero margin must never appear to be zero.
  return (value !== 0 && Math.abs(value) < 0.5 * 10 ** -digits
    ? value.toLocaleString(locale, { maximumSignificantDigits: 2 })
    : number) + " " + unit;
}

/** Only for generated load messages. Manufacturer references and user labels bypass this helper. */
export function presentMassText(text: string, unit: MassUnit, locale: string): string {
  if (unit === "kg") return text;
  return text.replace(/(\d+(?:[.,]\d+)?) (?:kg|kilogrammes|kilograms)\b/g, (_, kg: string) =>
    formatMass(Number(kg.replace(",", ".")), unit, locale)
  ).replaceAll("(kg)", "(lb)").replaceAll("kilogrammes", "livres").replaceAll("kilograms", "pounds");
}
