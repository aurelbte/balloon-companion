import { translator, type Language } from "../lib/i18n/messages.ts";
import { presentLabel } from "../lib/i18n/phasePresentation.ts";

export type MetarDisplay = { wind: string; visibility?: string; clouds?: string; phenomena?: string; cavok: boolean; temperature: string; dewPoint: string; qnh: string };

export function qnhHpaFromMetar(raw: string | null): number | null {
  const match = raw?.match(/\bQ(\d{4})\b/);
  return match ? Number(match[1]) : null;
}
export type TafPeriodDisplay = { label: string; wind: string; visibility?: string; clouds?: string; phenomena?: string; cavok: boolean };

const missing = "—";
const compass = ["Nord", "Nord-Nord-Est", "Nord-Est", "Est-Nord-Est", "Est", "Est-Sud-Est", "Sud-Est", "Sud-Sud-Est", "Sud", "Sud-Sud-Ouest", "Sud-Ouest", "Ouest-Sud-Ouest", "Ouest", "Ouest-Nord-Ouest", "Nord-Ouest", "Nord-Nord-Ouest"];
const signed = (value: string) => `${value.startsWith("M") ? "-" : ""}${Number(value.replace("M", ""))}°C`;
const dayHour = (value: string, language: Language) => translator(language, "phase")("dayHour", { day: Number(value.slice(0, 2)), hour: value.slice(2) });

function readableWind(raw: string, language: Language): string {
  const t = translator(language, "phase");
  const match = raw.match(/\b(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?KT\b/);
  if (!match) return missing;
  const knots = Number(match[2]);
  const direction = match[1] === "VRB" ? t("variable") : `${presentLabel(compass[Math.round(Number(match[1]) / 22.5) % 16], language)} (${match[1]}°)`;
  const gust = match[3] ? ` · ${t("gusts").toLowerCase()} ${Number(match[3])} kt` : "";
  return `${direction} · ${knots} kt${gust}`;
}

function readableVisibility(raw: string): string {
  if (/\b9999\b/.test(raw)) return "> 10 km";
  const metres = raw.match(/(?:^|\s)(\d{4})(?=\s|$)/);
  if (metres) return `${Number(metres[1]) / 1_000} km`;
  const statuteMiles = raw.match(/\b(\d+(?:\/\d+)?)SM\b/);
  if (!statuteMiles) return missing;
  const [whole, denominator] = statuteMiles[1].split("/").map(Number);
  const miles = denominator ? whole / denominator : whole;
  return `${Math.round(miles * 1.609 * 10) / 10} km`;
}

function readableClouds(raw: string, language: Language): string | undefined {
  if (/\b(?:CAVOK|NSC|NCD|SKC|CLR)\b/.test(raw)) return undefined;
  const labels: Record<string, string> = { FEW: "Quelques nuages", SCT: "Nuages épars", BKN: "Nuages fragmentés", OVC: "Couvert", VV: "Visibilité verticale" };
  const groups = [...raw.matchAll(/\b(FEW|SCT|BKN|OVC|VV)(\d{3})(?:CB|TCU)?\b/g)];
  return groups.length ? groups.map((group) => `${presentLabel(labels[group[1]], language)} ${translator(language, "phase")("at")} ${Number(group[2]) * 100} ft`).join(" · ") : undefined;
}

function readablePhenomena(raw: string, language: Language): string | undefined {
  const labels: Record<string, string> = { DZ: "Bruine", RA: "Pluie", SN: "Neige", SG: "Neige en grains", PL: "Granules de glace", GR: "Grêle", GS: "Grésil", FG: "Brouillard", BR: "Brume", HZ: "Brume sèche", FU: "Fumée", TS: "Orage", SH: "Averses", FZ: "Précipitations verglaçantes" };
  const found: string[] = [];
  for (const match of raw.matchAll(/(?:^|\s)(?:[-+]|VC)?(?:MI|PR|BC|DR|BL)?(DZ|RA|SN|SG|PL|GR|GS|FG|BR|HZ|FU|TS|SH|FZ)(?:DZ|RA|SN|SG|PL|GR|GS|FG|BR)?(?=\s|$)/g)) { const label = labels[match[1]]; if (label && !found.includes(label)) found.push(presentLabel(label, language)); }
  return found.length ? found.join(" · ") : undefined;
}

export function metarDisplay(raw: string, language: Language = "fr"): MetarDisplay {
  const temperature = raw.match(/\b(M?\d{2})\/(M?\d{2})\b/);
  const qnh = qnhHpaFromMetar(raw);
  const altimeter = raw.match(/\bA(\d{4})\b/);
  const cavok = /\bCAVOK\b/.test(raw); const visibility = readableVisibility(raw); const clouds = readableClouds(raw, language); const phenomena = readablePhenomena(raw, language);
  return { wind: readableWind(raw, language), ...(!cavok && visibility !== missing ? { visibility } : {}), ...(clouds ? { clouds } : {}), ...(!cavok && phenomena ? { phenomena } : {}), cavok, temperature: temperature ? signed(temperature[1]) : missing, dewPoint: temperature ? signed(temperature[2]) : missing, qnh: qnh !== null ? `${qnh} hPa` : altimeter ? `${altimeter[1].slice(0, 2)}.${altimeter[1].slice(2)} inHg` : missing };
}

export function tafValidity(raw: string, language: Language = "fr"): string {
  const match = raw.match(/\b(\d{4})\/(\d{4})\b/);
  return match ? translator(language, "phase")("validPeriod", { start: dayHour(match[1], language), end: dayHour(match[2], language) }) : missing;
}

export function tafPeriods(raw: string, language: Language = "fr"): TafPeriodDisplay[] {
  const t = translator(language, "phase");
  const markers = [...raw.matchAll(/\b(?:FM\d{6}|BECMG|TEMPO|PROB(?:30|40))\b/g)];
  const validity = raw.match(/\b\d{4}\/\d{4}\b/);
  const start = validity?.index === undefined ? 0 : validity.index + validity[0].length;
  const label = (marker: string) => marker.startsWith("FM") ? t("from", { day: dayHour(marker.slice(2, 6), language) }) : marker === "TEMPO" ? t("temporarily") : marker === "BECMG" ? t("becoming") : t("probability", { percent: marker.slice(4) });
  const slices = [{ label: t("initialPeriod"), start, end: markers[0]?.index ?? raw.length }, ...markers.map((marker, index) => ({ label: label(marker[0]), start: (marker.index ?? 0) + marker[0].length, end: markers[index + 1]?.index ?? raw.length }))];
  return slices.map((period) => { const source = raw.slice(period.start, period.end); const cavok = /\bCAVOK\b/.test(source); const visibility = readableVisibility(source); const clouds = readableClouds(source, language); const phenomena = readablePhenomena(source, language); return { label: period.label, wind: readableWind(source, language), ...(!cavok && visibility !== missing ? { visibility } : {}), ...(clouds ? { clouds } : {}), ...(!cavok && phenomena ? { phenomena } : {}), cavok }; });
}

type WindGroup = { speed: number; gust?: number };
function windGroups(raw: string): WindGroup[] { return [...raw.matchAll(/\b(?:VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?KT\b/g)].map((match) => ({ speed: Number(match[1]), ...(match[2] ? { gust: Number(match[2]) } : {}) })); }
function visibilityGroups(raw: string): number[] {
  const values = [...raw.matchAll(/(?:^|\s)(\d{4}|CAVOK)(?=\s|$)/g)].map((match) => match[1] === "CAVOK" || match[1] === "9999" ? 10_000 : Number(match[1]));
  return values;
}

export function aviationAnalysis(metarRaw: string | null, tafRaw: string | null, language: Language = "fr"): string {
  const t = translator(language, "phase");
  const metar = metarRaw ?? "";
  const taf = tafRaw ?? "";
  const all = `${metar} ${taf}`;
  const winds = windGroups(all);
  const visibilities = visibilityGroups(all);
  const sentences: string[] = [];
  if (winds.length > 1) {
    const delta = winds.at(-1)!.speed - winds[0].speed;
    sentences.push(Math.abs(delta) <= 2 ? t("stableWind") : delta > 0 ? t("strongerWind") : t("weakerWind"));
  } else if (winds.length === 1) sentences.push(t("observedWind", { speed: winds[0].speed }));
  const gusts = winds.flatMap(({ gust }) => gust === undefined ? [] : [gust]);
  if (gusts.length) sentences.push(t("gustSpeed", { speed: Math.max(...gusts) }));
  if (visibilities.length > 1 && Math.min(...visibilities.slice(1)) < visibilities[0]) sentences.push(t("lowerVisibility"));
  const phenomena: string[] = [];
  if (/\b(?:FG|BR)\b/.test(all)) phenomena.push(t("fogMist"));
  if (/\b(?:DZ|RA|SHRA|FZRA)\b/.test(all)) phenomena.push(t("rainMention"));
  if (/\b(?:TS|TSRA)\b/.test(all)) phenomena.push(t("stormsMention"));
  if (phenomena.length) sentences.push(t("mentions", { weather: phenomena.join(", ") }));
  if (sentences.length < 4) sentences.push(/\b(?:BECMG|TEMPO|FM\d{6}|PROB(?:30|40))\b/.test(taf) ? t("changeTaf") : t("noChangeTaf"));
  return sentences.slice(0, 4).join(" ").slice(0, 300).trim();
}
