"use client";
import { useClock } from "../../hooks/useClock";
import { useLanguage } from "../../contexts/LanguageContext";
import { buildGeneratedFlightTitle } from "../../lib/journalFlightTitle";
import Link from "next/link";
import { useFlightCompletionState } from "../../hooks/useFlightCompletionState";
import type { JournalFlight } from "../../lib/journalMockData";
import NavigationBar from "../NavigationBar";
import styles from "../../journal/Journal.module.css";
import { useUnitPreferences } from "../../contexts/UnitPreferencesContext";
import { formatFlightAltitude, formatFlightDistance, formatFlightSpeed } from "../../lib/unitPreferences";
import { roundJournalAltitudeMeters } from "../../lib/flightCompletion";


export default function JournalFlightStatistics({ flightId, initialFlight }: { flightId: string; initialFlight: JournalFlight | null }) {
  const { phase: t, presentRoute, locale } = useLanguage();
  const { clock } = useClock();
  const units = useUnitPreferences();
  const state = useFlightCompletionState();
  const flight = state.journalFlights.find(({ id }) => id === flightId) ?? initialFlight;
  if (!flight) return <main className={styles.screen}><div className={styles.layout}><Link href="/journal">{t("backJournal")}</Link><p>{t("missingFlightDot")}</p></div></main>;
  const stats = flight.statistics;
  const value = (number: number | null, unit: string, sign = false) => number === null ? "—" : `${sign && number > 0 ? "+" : ""}${number.toLocaleString(locale, { maximumFractionDigits: 1 })} ${unit}`;
  const altitude = (number: number | null) => number === null ? "—" : `${formatFlightAltitude(roundJournalAltitudeMeters(number)!, units.flightInstruments.altitudeUnit)} AMSL`;
  const speed = (number: number | null) => number === null ? "—" : formatFlightSpeed(number, units.flightInstruments.speedUnit, 1);
  const values = [[t("takeoff"), clock(flight.takeoffTime)], [t("land"), clock(flight.landingTime)], [t("duration"), `${flight.durationMinutes} min`], [t("distanceTravelled"), formatFlightDistance(flight.distanceKm, units.flightInstruments.distanceUnit)], [t("altAtLaunch"), altitude(stats.takeoffAltitudeAmslM)], [t("altAtLanding"), altitude(stats.landingAltitudeAmslM)], [t("maximumAltitude"), altitude(flight.maxAltitudeM)], [t("meanAltitude"), altitude(stats.averageAltitudeAmslM)], [t("maxSpeed"), speed(flight.maxSpeedKmh)], [t("averageSpeed"), speed(stats.averageSpeedKmh)], [t("minSpeed"), speed(stats.minimumInFlightSpeedKmh)], [t("logClimb"), value(stats.maximumClimbRateMps, "m/s", true)], [t("logDescent"), value(stats.maximumDescentRateMps, "m/s")], [t("averageTrack"), value(stats.averageHeadingDeg, "°")], [t("directDistance"), formatFlightDistance(stats.directDistanceKm, units.flightInstruments.distanceUnit)]] as const;
  return <main className={styles.screen}><div className={styles.layout}><Link href={`/journal/${flight.id}`} className={styles.backLink}>{t("backDetails")}</Link><header className={styles.detailHeader}><p className={styles.eyebrow}>{t("statistics")}</p><h1 className={styles.routeTitle}>{presentRoute(buildGeneratedFlightTitle(flight))}</h1><p className={styles.dateLine}>{flight.date}</p></header><section className={styles.statisticsGrid}>{values.map(([label, displayed]) => <article key={label} className={styles.statisticCard}><h2 className={styles.statisticLabel}>{label}</h2><p className={styles.statisticValue}>{displayed}</p></article>)}</section></div><NavigationBar activeItem="Journal" /></main>;
}
