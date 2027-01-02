import { useUnitPreferences } from "../contexts/UnitPreferencesContext";
import { formatClock } from "../lib/clock";

export function useClock() {
  const { timeFormat } = useUnitPreferences();
  return { timeFormat, clock: (value: string) => formatClock(value, timeFormat) };
}
