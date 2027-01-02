import { useLanguage } from "../contexts/LanguageContext";
import { useUnitPreferences } from "../contexts/UnitPreferencesContext";
import { formatMass, presentMassText } from "../lib/massPresentation";

export function useMassPresentation() {
  const { massUnit } = useUnitPreferences();
  const { locale, loadCopy } = useLanguage();
  return {
    massUnit,
    mass: (kg: number | null | undefined, digits?: number) => kg == null || !Number.isFinite(kg) ? "—" : formatMass(kg, massUnit, locale, digits),
    massText: (text: string) => presentMassText(text, massUnit, locale),
    loadCopy: (text: string) => presentMassText(loadCopy(text), massUnit, locale),
  };
}
