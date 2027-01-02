"use client";

import { useState, type ComponentPropsWithRef } from "react";
import { useUnitPreferences } from "../contexts/UnitPreferencesContext";
import { kilogramsFromInput, massInputValue } from "../lib/massPresentation";
import type { MassUnit } from "../lib/unitPreferences";

type Props = Omit<ComponentPropsWithRef<"input">, "value" | "onChange"> & {
  valueKg: string;
  onChangeKg: (value: string) => void;
};

// Keep incomplete decimals visible while typing, but pass only kg to the owning form.
export default function MassInput({ valueKg, onChangeKg, ...props }: Props) {
  const { massUnit } = useUnitPreferences();
  const [draft, setDraft] = useState<{ unit: MassUnit; text: string; kg: string }>();
  const value = draft?.unit === massUnit && draft.kg === valueKg
    ? draft.text : massInputValue(valueKg, massUnit);
  return <input {...props} value={value} onChange={event => {
    const text = event.target.value;
    const kg = kilogramsFromInput(text, massUnit);
    setDraft({ unit: massUnit, text, kg });
    onChangeKg(kg);
  }} />;
}
