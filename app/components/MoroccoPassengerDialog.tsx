"use client";
import TwelveHourInput from "./TwelveHourInput";
import { useClock } from "../hooks/useClock";
import { massInUnit } from "../lib/massPresentation";
import { useMassPresentation } from "../hooks/useMassPresentation";
import MassInput from "./MassInput";
import { useLanguage } from "../contexts/LanguageContext";
import { useEffect, useId, useRef, useState } from "react";
import { moroccoReferenceDraftEdited, resolveMoroccoDossierReference, type MoroccoDossierReference, type ResolvedMoroccoDossierReference } from "../lib/moroccoDossierReference";
import { createPortal } from "react-dom";
import { emptyMoroccoPassengers, moroccoPassengerWeight, prepareMoroccoPassengers, type MoroccoPassenger, type MoroccoPassengerSex } from "../lib/moroccoPassengers";

import { applyMoroccoDossierLoading, calculateMoroccoLoading, calculateMoroccoLandingMass, moroccoDefaultGasConsumption, moroccoChargeAltitudeAmsl, moroccoProjectedAltitudeAmsl, MOROCCO_LOADING_DEFAULTS, parseMoroccoMass, readMoroccoPassengerDraft, saveMoroccoPassengerDraft, type MoroccoDossierLoading } from "../lib/moroccoDossierLoading";
import { moroccoLandingMassConfigurationKey, moroccoMinimumLandingMass, type MoroccoLandingMassApplicability } from "../lib/moroccoMinimumLandingMass";
import type { DossierPdfInput } from "../lib/flightDossierPdf";
import type { LoadCalculationInput } from "../lib/loadPerformance/types";

type Props = { dossier?: DossierPdfInput["dossier"]; loadInput?: LoadCalculationInput; canonicalAltitudeAmslM?: number | null; onAltitudeChange?: (altitudeAmslM: number) => void; draftKey?: string; reference: ResolvedMoroccoDossierReference; onCancel: () => void; onExport: (passengers: readonly MoroccoPassenger[], reference: MoroccoDossierReference, loading: MoroccoDossierLoading, applicability?: MoroccoLandingMassApplicability, altitudeAmslM?: number) => void };
export default function MoroccoPassengerDialog({ reference, onCancel, onExport, dossier, loadInput, canonicalAltitudeAmslM, onAltitudeChange, draftKey }: Props) {
  const { phase: t, label: present, formats, locale } = useLanguage();
  const { clock, timeFormat } = useClock();
  const { mass, massText, massUnit } = useMassPresentation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [restored] = useState(() => draftKey ? readMoroccoPassengerDraft(draftKey) : null);
  const [pilot, setPilot] = useState(restored?.pilot ?? String(MOROCCO_LOADING_DEFAULTS.pilotKg));
  const [equipment, setEquipment] = useState(restored?.equipment ?? String(MOROCCO_LOADING_DEFAULTS.equipmentKg));
  const configurationKey = dossier ? moroccoLandingMassConfigurationKey(dossier.balloon) : "";
  const [gas, setGas] = useState(restored?.gas ?? (dossier ? String(moroccoDefaultGasConsumption(dossier.balloon) ?? "") : ""));
  // Keep the exact editing string, including a trailing decimal separator, until validation.
  const [altitudeDraft, setAltitudeDraft] = useState<string | null>(null);
  const canonicalAltitude = moroccoChargeAltitudeAmsl(loadInput, canonicalAltitudeAmslM, dossier?.operations?.load.plannedMaximumAltitudeMslM);
  const altitude = altitudeDraft ?? (canonicalAltitude === null ? "" : String(canonicalAltitude));
  // Reuse only an already established, still applicable review. No new proof is created by this dialog.
  const existingProof = restored?.minimumLandingMassApplicability;
  const applicability = dossier && existingProof && moroccoMinimumLandingMass(dossier.balloon, existingProof).kg !== null ? existingProof : undefined;
  const minimum = dossier ? moroccoMinimumLandingMass(dossier.balloon, applicability) : null;
  const [draftSaved, setDraftSaved] = useState(true);
  const restoredReferenceEdited = moroccoReferenceDraftEdited(restored, dossier);
  const writingTimeZone = restoredReferenceEdited ? restored?.referenceTimeZone ?? dossier?.launchTimeZone ?? reference.timeZone : reference.timeZone;
  const [referenceEdited, setReferenceEdited] = useState(restoredReferenceEdited);
  const [referenceDate, setReferenceDate] = useState(restored && restoredReferenceEdited ? restored.date : reference.date);
  const [referenceTime, setReferenceTime] = useState(restored && restoredReferenceEdited ? restored.time : reference.time);
  const [rows, setRows] = useState(() => restored?.rows ?? emptyMoroccoPassengers());
  const [weightDrafts, setWeightDrafts] = useState<Record<number, string>>(restored?.weightDrafts ?? {});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const update = (index: number, patch: Partial<MoroccoPassenger>) => {
    setRows(current => current.map((row, i) => i === index ? { ...row, ...patch } : row));
    setError(null);
  };
  useEffect(() => {
    if (draftKey) setDraftSaved(saveMoroccoPassengerDraft(draftKey, { ...restored, rows, weightDrafts, pilot, equipment, gas, configurationKey, minimumLandingMassApplicability: applicability, date: referenceDate, time: referenceTime, referenceEdited, referenceTimeZone: writingTimeZone }));
  }, [draftKey, restored, rows, weightDrafts, pilot, equipment, gas, configurationKey, applicability, referenceDate, referenceTime, referenceEdited, writingTimeZone]);
  const validateAltitude = () => {
    const value = moroccoProjectedAltitudeAmsl(altitude, "AMSL", loadInput?.launchElevationMslM);
    if (altitudeDraft !== null || value !== loadInput?.plannedMaximumAltitudeMslM) {
      if (!onAltitudeChange) throw new Error("Synchronisation de l’altitude indisponible.");
      onAltitudeChange(value);
      setAltitudeDraft(null);
    }
    return value;
  };
  const weight = (row: MoroccoPassenger) => moroccoPassengerWeight(row.sex, row.customWeightKg);
  const resetWeight = (index: number) => {
    setWeightDrafts(current => { const next = { ...current }; delete next[index]; return next; });
    update(index, { customWeightKg: undefined });
  };
  const count = rows.filter(row => row.sex !== "").length;
  const loading: MoroccoDossierLoading = { pilotKg: parseMoroccoMass(pilot), equipmentKg: parseMoroccoMass(equipment), passengerCount: count,
    ...(gas.trim() ? { expectedGasConsumptionKg: parseMoroccoMass(gas) } : {}) };
  let summary: ReturnType<typeof calculateMoroccoLoading> | null = null;
  let preview: DossierPdfInput["dossier"]["operations"] | undefined;
  let landingPreview: ReturnType<typeof calculateMoroccoLandingMass> | undefined;
  let validationError: string | null = null;
  try {
    summary = calculateMoroccoLoading(rows, loading);
    let previewAltitude: number | undefined;
    try { previewAltitude = moroccoProjectedAltitudeAmsl(altitude, "AMSL", loadInput?.launchElevationMslM); }
    catch (cause) { validationError = cause instanceof Error ? cause.message : "Altitude invalide."; }
    if (dossier) {
      const prepared = applyMoroccoDossierLoading({ dossier, weather: null, passengers: rows, loading, loadInput: loadInput ? { ...loadInput, plannedMaximumAltitudeMslM: previewAltitude } : undefined, minimumLandingMassApplicability: applicability });
      preview = prepared.dossier.operations;
      landingPreview = calculateMoroccoLandingMass(prepared);
    }
  } catch (cause) { validationError = cause instanceof Error ? cause.message : "Chargement invalide."; }
  return createPortal(<dialog ref={dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onCancel(); }} className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-[var(--bc-color-canvas)] p-0 text-[var(--bc-color-text)] backdrop:bg-black/60 sm:m-auto sm:h-auto sm:max-h-[92dvh] sm:w-[min(960px,96vw)] sm:rounded-2xl">
    <form className="flex max-h-dvh flex-col sm:max-h-[92dvh]" onSubmit={event => {
      event.preventDefault();
      try { const editedReference = { date: referenceDate, time: referenceTime, timeZone: writingTimeZone }; resolveMoroccoDossierReference({ startedAt: reference.iso, launchTimeZone: writingTimeZone }, editedReference); prepareMoroccoPassengers(rows); calculateMoroccoLoading(rows, loading); if (validationError) throw new Error(validationError); const validatedAltitude = validateAltitude(); onExport(rows, editedReference, loading, applicability, validatedAltitude); } catch (cause) { setError(cause instanceof Error ? cause.message : "Listing invalide."); }
    }}>
      <header className="shrink-0 border-b px-4 pb-3 pt-[max(16px,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3"><h2 id={titleId} className="text-base font-semibold">{t("moroccoPassengers")}</h2><button type="button" onClick={onCancel} className="min-h-11 rounded-lg px-3">{t("cancel")}</button></div>
        <details className="mt-1 text-xs"><summary className="min-h-11 cursor-pointer py-3">{t("dossier")} {referenceDate} · {clock(referenceTime)} ({writingTimeZone})</summary>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <label className="min-w-0 text-xs">{t("dossierDay")}<input type="date" required value={referenceDate} onChange={event => { setReferenceEdited(true); setReferenceDate(event.target.value); setError(null); }} className="mt-1 min-h-11 w-full min-w-0 rounded-lg border bg-[var(--bc-surface)] px-2 text-base" /></label>
          <label className="min-w-0 text-xs">{t("dossierTime")}{timeFormat === "12h" ? <TwelveHourInput required label={t("dossierTime")} value={referenceTime}
            onChange={time => { setReferenceEdited(true); setReferenceTime(time); setError(null); }} /> : <input type="time" lang="fr-FR" required step="60" value={referenceTime} onChange={event => { setReferenceEdited(true); setReferenceTime(event.target.value); setError(null); }} className="mt-1 min-h-11 w-full min-w-0 rounded-lg border bg-[var(--bc-surface)] px-2 text-base" />}</label>
        </div>
        <p className="mt-1 text-xs">{t("writing")} {writingTimeZone}. {t("launchZone")} {dossier?.launchTimeZone ?? t("timezoneMissing")}. {t("timeUnchanged")}</p>
        </details>
        {reference.warning && <p role="status" className="mt-1 text-xs">{present(reference.warning)}</p>}
        <p className="mt-1 text-xs">{t("seats")}</p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        <div className="mb-3 grid grid-cols-2 gap-3">
          <label className="min-w-0 text-xs">{massText(t("pilotKg"))}<MassInput aria-label={massText(t("pilotKg"))} type="number" min={massInUnit(0.01, massUnit)} step="any" required valueKg={pilot} onChangeKg={value => { setPilot(value); setError(null); }} className="mt-1 min-h-11 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base" /></label>
          <label className="min-w-0 text-xs">{massText(t("equipmentKg"))}<MassInput aria-label={massText(t("equipmentKg"))} type="number" min="0" step="any" required valueKg={equipment} onChangeKg={value => { setEquipment(value); setError(null); }} className="mt-1 min-h-11 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base" /></label>
          <label className="min-w-0 text-xs">{massText(t("gasKg"))}<MassInput aria-label={massText(t("gasKg"))} type="number" min="0" step="any" valueKg={gas} onChangeKg={value => { setGas(value); setError(null); }} className="mt-1 min-h-11 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base" /></label>
          <label className="min-w-0 text-xs">{t("projectedAltitude")}<input aria-label={t("projectedAltitude")} type="text" inputMode="decimal" required value={altitude} onChange={event => {
            setAltitudeDraft(event.target.value); setError(null);
          }} onBlur={() => { try { validateAltitude(); setError(null); } catch (cause) { setError(cause instanceof Error ? cause.message : "Altitude invalide."); } }} className="mt-1 min-h-11 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base" /></label>
          {altitudeDraft !== null && <p className="col-span-2 text-xs">{t("editingAltitude")}</p>}
          <p className="col-span-2 text-xs">{t("extraEquipment")}</p>
          {dossier && moroccoDefaultGasConsumption(dossier.balloon) !== undefined && <p className="col-span-2 text-xs">{massText(t("gasProposed"))}</p>}
          <div aria-live="polite" className="col-span-2 rounded-lg border p-3 text-xs">
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
              <dt>{t("takeoffMass")}</dt><dd>{preview?.load.plannedMassKg == null ? t("notAvailable") : mass(preview.load.plannedMassKg)}</dd>
              <dt>{t("gas")}</dt><dd>{loading.expectedGasConsumptionKg !== undefined && Number.isFinite(loading.expectedGasConsumptionKg) ? mass(loading.expectedGasConsumptionKg) : t("unspecified")}</dd>
              <dt>{t("estimatedLandingMass")}</dt><dd>{landingPreview?.landingKg === null || landingPreview?.landingKg === undefined ? t("notAvailable") : mass(landingPreview.landingKg)}</dd>
            </dl>
            {landingPreview && <p className="mt-2">{massText(present(landingPreview.notice))}</p>}
            <p className="mt-2">{minimum?.kg == null ? t("checkMinimum") : `${t("manufacturerMinimum")} ${mass(minimum.kg)}`}</p>
          </div>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {rows.map((row, index) => <fieldset key={index} className="min-w-0 rounded-xl border p-3">
            <legend className="px-1 text-sm font-semibold">{t("passenger", { number: index + 1 })}</legend>
            <div className="grid grid-cols-2 gap-2">
              {([ ["lastName", "Nom"], ["firstName", "Prénom"], ["nationality", "Nationalité"] ] as const).map(([key, label]) => <label key={key} className={`min-w-0 text-xs ${key === "nationality" ? "col-span-2" : ""}`}>{present(label)}<input autoFocus={index === 0 && key === "lastName"} type="text" autoComplete="off" value={row[key]} onChange={event => update(index, { [key]: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base" /></label>)}
              <label className="min-w-0 text-xs">{t("sex")}<select value={row.sex} onChange={event => update(index, { sex: event.target.value as MoroccoPassengerSex })} className="mt-1 min-h-11 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base"><option value="">—</option>{["H", "F", "E"].map(sex => <option key={sex}>{sex}</option>)}</select></label>
              <div className="min-w-0 text-xs"><label>{massText(t("weight"))}<MassInput type="text" inputMode="decimal" aria-invalid={row.customWeightKg !== undefined && (!Number.isFinite(row.customWeightKg) || row.customWeightKg <= 0)} valueKg={weightDrafts[index] ?? (weight(row) === null ? "" : String(weight(row)))} onChangeKg={raw => {
                setWeightDrafts(current => ({ ...current, [index]: raw }));
                const normalized = raw.trim().replace(",", ".");
                update(index, { customWeightKg: /^\d+(?:\.\d*)?$/.test(normalized) ? Number(normalized) : NaN });
              }}  className="mt-1 min-h-11 w-full rounded-lg border bg-[var(--bc-surface)] px-2 text-base" /></label><button type="button" onClick={() => resetWeight(index)} className="min-h-11 px-2 underline" aria-label={t("automaticWeight", { number: index + 1 })}>Auto</button></div>
            </div>
            <button type="button" className="mt-1 min-h-11 px-2 text-xs underline" aria-label={t("removePassenger", { number: index + 1 })} onClick={() => {
              setWeightDrafts(current => { const next = { ...current }; delete next[index]; return next; });
              update(index, { lastName: "", firstName: "", nationality: "", sex: "", customWeightKg: undefined });
            }}>{t("removeThis")}</button>
          </fieldset>)}
        </div>
      </div>
      <footer className="shrink-0 border-t px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
        <p aria-live="polite" className="text-sm font-semibold">{t(formats.one(count) ? "passengerOne" : "passengerOther", { count })} · {summary === null ? t("checkWeight") : massText(t("passengerWeight", { weight: massUnit === "kg" ? summary.passengersKg.toLocaleString(locale) : summary.passengersKg }))}</p>
        <p className="mt-1 text-xs">{t("savedDraft")}</p>
        {!draftSaved && <p role="status" className="mt-1 text-xs">{t("draftError")}</p>}
        {(error || validationError) && <p role="alert" className="mt-2 text-sm text-red-600">{massText(present(error || validationError || ""))}</p>}
        <button type="submit" className="mt-3 min-h-12 w-full rounded-xl bg-[var(--bc-accent)] px-4 font-semibold text-[var(--bc-accent-foreground)]">{t("exportMorocco")}</button>
      </footer>
    </form>
  </dialog>, document.body);
}
