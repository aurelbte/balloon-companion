"use client";

import { useLanguage } from "../../../contexts/LanguageContext";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OfficialAscensionForm, {
  type OfficialAscensionFormValues,
} from "../../../components/journal/OfficialAscensionForm";
import {
  defaultOfficialAscensionInput,
  DEMO_COMPLETION_FLIGHT_ID,
  roundJournalAltitudeMeters,
} from "../../../lib/flightCompletion";
import {
  FLIGHT_COMPLETION_SAVE_ERROR,
  ensureDemoCompletionPersisted,
  loadFlightCompletionState,
  persistOfficialAscension,
} from "../../../lib/flightCompletionStorage";
import { loadBalloonRegistry } from "../../../lib/balloonStorage";
import { resolvePreparationBalloon } from "../../../lib/preparationBalloonSelection";
import { officialFieldsForBalloon } from "../../../lib/balloons";
import { loadPreparationDraft } from "../../../lib/preparationDraftStorage";
import { useFlightCompletionState } from "../../../hooks/useFlightCompletionState";

function toFormValues(flightId: string): OfficialAscensionFormValues {
  const defaults = defaultOfficialAscensionInput();
  const state = loadFlightCompletionState();
  const flight = state.journalFlights.find(({ id }) => id === flightId);
  const existing = state.officialAscensions.find(({ sourceFlightId }) => sourceFlightId === flightId);
  const preparationBalloonId = loadPreparationDraft()?.balloonName;
  const registry = loadBalloonRegistry();
  const selectedBalloon = flight?.balloonRegistration
    ? registry.balloons.find(({ registration }) => registration === flight.balloonRegistration) ?? null
    : resolvePreparationBalloon(registry.balloons, preparationBalloonId, registry.activeBalloonId);
  const flightValues = flight ? { dateIso: flight.dateIso, date: flight.date, registration: flight.balloonRegistration, departure: flight.departure, arrival: flight.arrival, maximumAltitudeM: flight.maxAltitudeM, officialDurationMinutes: flight.durationMinutes } : {};
  const value = existing ?? { ...defaults, ...flightValues, ...(selectedBalloon ? officialFieldsForBalloon(selectedBalloon) : {}) };
  return {
    dateIso: value.dateIso,
    balloonModel: value.balloonModel,
    balloonManufacturer: value.balloonManufacturer ?? "",
    registration: value.registration,
    departure: value.departure,
    arrival: value.arrival,
    category: value.category,
    pilotFunction: value.pilotFunction,
    regulatoryRole: value.regulatoryRole,
    supervisedByFiB: value.supervisedByFiB,
    nightFlight: value.nightFlight,
    maximumAltitudeM: value.maximumAltitudeM === null ? "" : String(roundJournalAltitudeMeters(value.maximumAltitudeM)),
    officialDurationMinutes: value.officialDurationMinutes,
    flightNature: value.flightNature ?? "STANDARD",
    takeoffCount: value.takeoffCount === undefined ? "1" : String(value.takeoffCount),
    landingCount: value.landingCount === undefined ? "1" : String(value.landingCount),
    instructorName: value.instructor?.name ?? "",
    instructorLicenceNumber: value.instructor?.licenceNumber ?? "",
    examinerName: value.examiner?.name ?? "",
    examinerLicenceNumber: value.examiner?.licenceNumber ?? "",
    observations: value.observations,
  };
}

function ValidateAscensionContent() {
  const { phase: t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const flightId = searchParams.get("flightId") ?? DEMO_COMPLETION_FLIGHT_ID;
  const completionState = useFlightCompletionState();
  const sourceFlight = completionState.journalFlights.find(({ id }) => id === flightId);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [initialValues, setInitialValues] = useState<OfficialAscensionFormValues | null>(null);

  useEffect(() => {
    if (flightId === DEMO_COMPLETION_FLIGHT_ID) ensureDemoCompletionPersisted();
    const timer = window.setTimeout(() => setInitialValues(toFormValues(flightId)), 0);
    return () => window.clearTimeout(timer);
  }, [flightId]);

  if (!initialValues) return null;

  return (
    <OfficialAscensionForm
      mode="VALIDATE"
      title={t("validateAscent")}
      backLabel={t("summary")}
      submitLabel={t("validateAscent")}
      gpsDurationMinutes={sourceFlight?.durationMinutes}
      initialValues={initialValues}
      submissionError={saveError}
      onCancel={(dirty) => {
        if (!dirty || window.confirm(t("discardChanges"))) {
          router.push(`/journal/${encodeURIComponent(flightId)}`);
        }
      }}
      onSubmit={(input) => {
        try {
          if (!persistOfficialAscension(flightId, input).persisted) {
            setSaveError(FLIGHT_COMPLETION_SAVE_ERROR);
            return false;
          }
        } catch {
          setSaveError(FLIGHT_COMPLETION_SAVE_ERROR);
          return false;
        }
        setSaveError(null);
        try { window.sessionStorage.setItem("balloon-companion-journal-view", "logbook"); } catch { /* Optional preference. */ }
        router.push("/journal");
        return true;
      }}
    />
  );
}

export default function ValidateAscensionPage() {
  return <Suspense fallback={null}><ValidateAscensionContent /></Suspense>;
}
