"use client";

import { useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import { clockParts, toCivilTime, type Period } from "../lib/clock";

type Props = {
  value: string;
  label: string;
  onChange: (time: string) => void;
  required?: boolean;
  explicitPeriod?: boolean;
};

export default function TwelveHourInput({ value, label, onChange, required, explicitPeriod }: Props) {
  const { common } = useLanguage();
  const [draft, setDraft] = useState<{ time: string; period: Period | ""; civil: string }>();
  const current = draft?.civil === value ? draft : clockParts(value);
  const time = current?.time ?? "";
  const period = explicitPeriod && current !== draft ? "" : current?.period ?? "";

  function change(next: string, meridiem: Period | "") {
    const civil = toCivilTime(next, meridiem);
    setDraft({ time: next, period: meridiem, civil });
    onChange(civil);
  }

  return <span className="flex items-center gap-1">
    <input type="text" inputMode="numeric" autoComplete="off" aria-label={label}
      className="min-w-0 w-16 flex-1 bg-transparent text-sm font-semibold" placeholder="—:—"
      aria-invalid={Boolean(time && !toCivilTime(time, period))}
      required={required} pattern="(0?[1-9]|1[0-2]):[0-5][0-9]" value={time}
      onChange={event => {
        const digits = event.target.value.replace(/\D/g, "").slice(0, 4);
        change(digits.length > 2 ? digits.slice(0, 2) + ":" + digits.slice(2) : digits, period);
      }} />
    <select aria-label={common("period")} className="min-h-11 min-w-0 w-14 bg-transparent text-sm font-semibold"
      required={required} value={period} onChange={event => change(time, event.target.value as Period | "")}>
      <option value="">—</option>
      <option value="AM">AM</option>
      <option value="PM">PM</option>
    </select>
  </span>;
}
