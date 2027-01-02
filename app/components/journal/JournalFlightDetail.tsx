"use client";

import { useClock } from "../../hooks/useClock";
import { useLanguage } from "../../contexts/LanguageContext";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BarChart3, ChevronRight, FileDown, Gauge, NotebookPen } from "lucide-react";
import NavigationBar from "../NavigationBar";
import { useFlightCompletionState } from "../../hooks/useFlightCompletionState";
import type { JournalFlight } from "../../lib/journalMockData";
import styles from "../../journal/Journal.module.css";
import JournalFlightMap from "./JournalFlightMap";
import JournalFlightTitle from "./JournalFlightTitle";
import { buildFactualFlightLabel, buildGeneratedFlightTitle } from "../../lib/journalFlightTitle";
import { exportBcFlight } from "../../lib/bcFlightExport";
import { IndexedDbRecordedFlightStorage } from "../../lib/recordedFlightStorage";
import { persistJournalFlightNotes } from "../../lib/flightCompletionStorage";
import { useUnitPreferences } from "../../contexts/UnitPreferencesContext";
import { formatFlightAltitude, formatFlightDistance, formatFlightSpeed } from "../../lib/unitPreferences";
import { roundJournalAltitudeMeters } from "../../lib/flightCompletion";
import FlightNoteDialog from "./FlightNoteDialog";
import FlightExportDialog from "./FlightExportDialog";
import { exportGpx } from "../../lib/gpxExport";
import PassengerMemoryDialog from "./PassengerMemoryDialog";
import { formatPassengerMemoryDuration } from "../../lib/passengerMemory";
import { exportPassengerMemory } from "../../lib/passengerMemoryExport";
import { useBalloonAuth } from "../../contexts/AuthContext";
import type { RecordedFlight } from "../../lib/recordedFlight";
import { useBalloonRegistryState } from "../../hooks/useBalloons";

export default function JournalFlightDetail({ flightId, initialFlight }: { flightId: string; initialFlight: JournalFlight | null }) {
  const { phase: t } = useLanguage();
  const { clock } = useClock();
  const units = useUnitPreferences();
  const auth = useBalloonAuth();
  const balloonState = useBalloonRegistryState();
  const state = useFlightCompletionState();
  const flight = state.journalFlights.find(({ id }) => id === flightId) ?? initialFlight;
  const [noteEditorOpen, setNoteEditorOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [passengerMemoryFlight, setPassengerMemoryFlight] = useState<RecordedFlight | null>(null);
  const [displayedNote, setDisplayedNote] = useState<string | null>(flight?.notes ?? null);
  useEffect(() => setDisplayedNote(flight?.notes ?? null), [flight?.notes]);
  if (!flight) return <main className={styles.screen}><div className={styles.layout}><Link href="/journal" className={styles.backLink}>{t("backJournal")}</Link><p>{t("missingHere")}</p></div><NavigationBar activeItem="Journal" /></main>;
  const ids = [...new Set([...state.journalFlights.map(({ id }) => id), flight.id])];
  const completionFlight = state.journalFlights.find(({ id }) => id === flight.id);
  const linkedAscension = state.officialAscensions.find(({ sourceFlightId }) => sourceFlightId === flight.id);
  const routeName = buildGeneratedFlightTitle(flight);
  const factualName = buildFactualFlightLabel(flight);
  const loadExportFlight = async () => {
    const sourceFlightId = (flight as JournalFlight & { sourceFlightId?: string }).sourceFlightId ?? flight.id;
    const recordedFlight = await new IndexedDbRecordedFlightStorage().getFlight(sourceFlightId);
    if (!recordedFlight) throw new Error("RecordedFlight introuvable");
    return recordedFlight;
  };
  const saveNote = async (notes: string | null) => {
    if (flight.origin === "REAL_GPS") {
      const sourceFlightId = (flight as JournalFlight & { sourceFlightId?: string }).sourceFlightId ?? flight.id;
      const updated = await new IndexedDbRecordedFlightStorage().updateFlightNotes(sourceFlightId, notes);
      if (!updated) throw new Error("RecordedFlight introuvable");
    }
    persistJournalFlightNotes(flight.id, notes);
    setDisplayedNote(notes);
    setNoteEditorOpen(false);
  };
  return <main id="flight-detail-top" className={`${styles.screen} ${styles.detailScreen}`}><div className={`${styles.layout} ${styles.detailLayout}`}>
    <Link href="/journal" className={styles.backLink}>{t("backJournal")}</Link>
    <header className={styles.detailHeader}><JournalFlightTitle flightId={flight.id} automaticName={routeName} secondaryName={factualName} availableFlightIds={ids} className={styles.routeTitle} secondaryClassName={styles.automaticRouteTitle} /><p className={styles.dateLine}>{flight.date} {t("takeoffDot")} {clock(flight.takeoffTime)}</p><div className={styles.primaryMetrics}><p><span>{t("duration")}</span><strong>{flight.durationMinutes} min</strong></p><p><span>{t("logDistance")}</span><strong>{formatFlightDistance(flight.distanceKm, units.flightInstruments.distanceUnit)}</strong></p></div></header>
    <JournalFlightMap key={flight.id} flight={flight} />
    {completionFlight && <section className={styles.logbookLinkCard}><div><span>{t("ascentBook")}</span><strong>{completionFlight.logbookStatus === "CARNET_VALIDATED" ? t("logValidated") : completionFlight.logbookStatus === "JOURNAL_ONLY" ? t("journalOnly") : t("logToConfirm")}</strong></div>{completionFlight.logbookStatus === "CARNET_VALIDATED" && linkedAscension ? <div><Link href={`/journal/ascension/${encodeURIComponent(linkedAscension.id)}`}>{t("viewAscent")}</Link><Link href={`/flight/complete/ascension?flightId=${encodeURIComponent(flight.id)}`}>{t("editAscent")}</Link></div> : <Link href={`/flight/complete/ascension?flightId=${encodeURIComponent(flight.id)}`}>{t("addLog")}</Link>}</section>}
    <section className={styles.moduleGrid} aria-label={t("flightInfo")}>
      <Link href={`/journal/${flight.id}/graphs`} className={`${styles.moduleCard} ${styles.moduleLink}`}><h2 className={styles.moduleTitle}><BarChart3 size={16} /> {t("graphs")}</h2><p className={styles.moduleValue}>{t("altSpeed")}</p><p className={styles.moduleAction}><span>{t("viewCharts")}</span><ChevronRight size={15} /></p></Link>
      <Link href={`/journal/${flight.id}/statistics`} className={`${styles.moduleCard} ${styles.moduleLink}`}><h2 className={styles.moduleTitle}><Gauge size={16} /> {t("statistics")}</h2><div className={styles.statGrid}><p><span>{t("maxAltitude")}</span><strong>{flight.maxAltitudeM === null ? "—" : formatFlightAltitude(roundJournalAltitudeMeters(flight.maxAltitudeM)!, units.flightInstruments.altitudeUnit)}</strong></p><p><span>{t("speedMaxShort")}</span><strong>{flight.maxSpeedKmh === null ? "—" : formatFlightSpeed(flight.maxSpeedKmh, units.flightInstruments.speedUnit)}</strong></p></div><p className={styles.moduleAction}><span>{t("viewStatistics")}</span><ChevronRight size={15} /></p></Link>
      <article className={`${styles.moduleCard} ${styles.moduleLink}`} role="button" tabIndex={0} aria-label={displayedNote ? t("editNote") : t("addNote")} onClick={() => setNoteEditorOpen(true)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setNoteEditorOpen(true); } }}><h2 className={styles.moduleTitle}><NotebookPen size={16} /> {t("notes")}</h2><p className={`${styles.moduleValue} ${styles.flightNotePreview}`}>{displayedNote ?? t("noNote")}</p></article>
      <article className={`${styles.moduleCard} ${styles.moduleLink}`} role="button" tabIndex={0} aria-label={t("exportOptions")} onClick={() => setExportDialogOpen(true)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setExportDialogOpen(true); } }}><h2 className={styles.moduleTitle}><FileDown size={16} /> {t("export")}</h2><p className={`${styles.moduleValue} ${styles.exportFormats}`}>{t("exportTypes")}</p></article>
    </section>
  </div>{noteEditorOpen && <FlightNoteDialog initialNote={displayedNote ?? ""} onCancel={() => setNoteEditorOpen(false)} onSave={saveNote} />}{exportDialogOpen && <FlightExportDialog onClose={() => setExportDialogOpen(false)} onPreparePassengerMemory={async () => setPassengerMemoryFlight(await loadExportFlight())} onExportGpx={async () => { const recordedFlight = await loadExportFlight(); await exportGpx(recordedFlight, { date: flight.date, departure: flight.departure, arrival: flight.arrival }); }} onExportBcFlight={async () => { await exportBcFlight(await loadExportFlight()); }} />}{passengerMemoryFlight && <PassengerMemoryDialog defaultDuration={formatPassengerMemoryDuration(passengerMemoryFlight.summary.durationSeconds)} balloons={balloonState.registry.balloons} recordedFlightBalloonRegistration={passengerMemoryFlight.balloonRegistration} activeBalloonId={balloonState.registry.activeBalloonId} onCancel={() => setPassengerMemoryFlight(null)} onCreate={async (displayedDuration, balloonId) => { const selectedBalloon = balloonState.registry.balloons.find(({ id }) => id === balloonId); if (!selectedBalloon) throw new Error("Ballon introuvable"); await exportPassengerMemory({ recordedFlight: passengerMemoryFlight, journalFlight: flight, units: units.flightInstruments, displayedDuration, pilot: auth.user, selectedBalloon }); setPassengerMemoryFlight(null); }} />}<NavigationBar activeItem="Journal" /></main>;
}
