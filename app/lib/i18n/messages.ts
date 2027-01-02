import { phasefr } from "./phasefr.ts";
import { phaseenGB } from "./phaseenGB.ts";
import { authfr } from "./authfr.ts";
import { authenGB } from "./authenGB.ts";
import { commonfr } from "./commonfr.ts";
import { commonenGB } from "./commonenGB.ts";
import { morefr } from "./morefr.ts";
import { moreenGB } from "./moreenGB.ts";

export const languages = {
  fr: { name: "Français", country: "France", flag: "🇫🇷" },
  "en-GB": { name: "English (UK)", country: "United Kingdom", flag: "🇬🇧" },
} as const;
export type Language = keyof typeof languages;
export const french = { auth: authfr, common: commonfr, more: morefr, phase: phasefr };
type Domains = typeof french;
type ParametersOf<S> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | ParametersOf<Rest> : never;
type Dictionary = { [D in keyof Domains]: Record<keyof Domains[D], string> };
type Matching<T extends Dictionary> = {
  [D in keyof Domains]: {
    [K in keyof Domains[D]]: [ParametersOf<T[D][K & keyof T[D]]>] extends [ParametersOf<Domains[D][K]>]
      ? [ParametersOf<Domains[D][K]>] extends [ParametersOf<T[D][K & keyof T[D]]>] ? string : never
      : never;
  };
};
const english = { auth: authenGB, common: commonenGB, more: moreenGB, phase: phaseenGB } satisfies Dictionary;
type ExtraKeys<T extends Dictionary> = {
  [D in keyof Domains]: Record<Exclude<keyof T[D], keyof Domains[D]>, never>
};
export const dictionaries = { fr: french, "en-GB": english } satisfies Record<Language, Matching<typeof english> & ExtraKeys<typeof english>>;

type Args<S> = [ParametersOf<S>] extends [never] ? [] : [Record<ParametersOf<S>, string | number>];

export function translator<D extends keyof Domains>(language: Language, domain: D) {
  const messages: Dictionary[D] = dictionaries[language][domain];
  return <K extends keyof Domains[D]>(key: K, ...args: Args<Domains[D][K]>) => {
    const values: Record<string, string | number> = args[0] ?? {};
    return String(messages[key]).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
  };
}

export function createFormats(language: Language) {
  const locale = language === "fr" ? "fr-FR" : language;
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale);
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium", hourCycle: "h23" });
  const publication = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" });
  const plural = new Intl.PluralRules(locale);
  return { number, date, dateTime, publication, one: (count: number) => plural.select(count) === "one" };
}
