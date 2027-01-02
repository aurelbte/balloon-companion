"use client";
import { useLanguage } from "../../contexts/LanguageContext";
import { buildGeneratedFlightTitle } from "../../lib/journalFlightTitle";
import Link from "next/link";
import { useFlightCompletionState } from "../../hooks/useFlightCompletionState";
import type { JournalFlight } from "../../lib/journalMockData";
import NavigationBar from "../NavigationBar";
import styles from "../../journal/Journal.module.css";
import JournalChart from "./JournalChart";
import { useRecordedFlightJournalPointsState } from "../../hooks/useRecordedFlightJournalPoints";
import { useUnitPreferences } from "../../contexts/UnitPreferencesContext";
import { kmhToKnots, metresToFeet } from "../../lib/unitPreferences";
import { journalChartDurationMinutes } from "../../lib/journalChart";

export default function JournalFlightGraphs({ flightId, initialFlight }: { flightId: string; initialFlight: JournalFlight | null }) {
  const { phase: t, presentRoute } = useLanguage();
  const state = useFlightCompletionState();
  const flight = state.journalFlights.find(({ id }) => id === flightId) ?? initialFlight;
  if (!flight) return <main className={styles.screen}><div className={styles.layout}><Link href="/journal">{t("backJournal")}</Link><p>{t("missingFlightDot")}</p></div></main>;
  return <HydratedGraphs flight={flight} />;
}

function HydratedGraphs({ flight }: { flight: JournalFlight }) {
  const { phase: t, presentRoute } = useLanguage();
  const units = useUnitPreferences();
  const { points } = useRecordedFlightJournalPointsState(flight, true);
  const altitude = points.map((point) => ({ x: point.elapsedMinutes, y: point.altitudeM === null ? null : units.flightInstruments.altitudeUnit === "ft" ? metresToFeet(point.altitudeM) : point.altitudeM }));
  const speed = points.map((point) => ({ x: point.elapsedMinutes, y: point.speedKmh === null ? null : units.flightInstruments.speedUnit === "kt" ? kmhToKnots(point.speedKmh) : point.speedKmh }));
  const availableAltitudes = altitude.flatMap(({ y }) => y === null ? [] : [y]);
  const availableSpeeds = speed.flatMap(({ y }) => y === null ? [] : [y]);
  const durationMinutes = journalChartDurationMinutes(points);
  const altitudeStep = units.flightInstruments.altitudeUnit === "ft" ? 500 : 250;
  const altitudeMinimum = units.flightInstruments.altitudeUnit === "ft" ? 3000 : 1000;
  return <main className={styles.screen}><div className={styles.layout}><Link href={`/journal/${flight.id}`} className={styles.backLink}>{t("backDetails")}</Link><header className={styles.detailHeader}><p className={styles.eyebrow}>{t("graphs")}</p><h1 className={styles.routeTitle}>{presentRoute(buildGeneratedFlightTitle(flight))}</h1><p className={styles.dateLine}>{flight.date}</p></header><div className={styles.graphs}>{availableAltitudes.length > 1 ? <JournalChart title={t("altitude")} unit={`${units.flightInstruments.altitudeUnit} AMSL`} axisUnit={units.flightInstruments.altitudeUnit} color="var(--bc-color-navigation-strong)" yMaximum={Math.max(altitudeMinimum, Math.ceil(Math.max(...availableAltitudes) / altitudeStep) * altitudeStep)} yStep={altitudeStep} durationMinutes={durationMinutes} tooltipLabel={t("altitude").toUpperCase()} tooltipUnavailableLabel={t("altUnavailable")} tooltipFractionDigits={0} tooltipTimePrefix={t("timeFlight") + " "} points={altitude} /> : <p>{t("altUnavailable")}</p>}{availableSpeeds.length > 1 ? <JournalChart title={t("groundSpeed")} unit={units.flightInstruments.speedUnit} axisUnit={units.flightInstruments.speedUnit} color="var(--bc-color-launch)" yMaximum={Math.max(30, Math.ceil(Math.max(...availableSpeeds) / 5) * 5)} yStep={5} durationMinutes={durationMinutes} tooltipLabel={t("groundSpeed").toUpperCase()} tooltipUnavailableLabel={t("speedUnavailable")} tooltipFractionDigits={1} points={speed} /> : <p>{t("speedUnavailable")}</p>}</div></div><NavigationBar activeItem="Journal" /></main>;
}
