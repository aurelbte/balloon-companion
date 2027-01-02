"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { CalendarDays, ChevronLeft } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useBalloons } from "../../hooks/useBalloons";
import { balloonUiDisplayName as balloonDisplayName } from "../../lib/balloonCatalog";
import { officialFieldsForBalloon } from "../../lib/balloons";
import { NEW_BALLOON_RETURN_KEY, NEW_BALLOON_SELECTION_KEY } from "../../lib/balloonStorage";
import { pilotFunctionForRegulatoryRole, roundJournalAltitudeMeters, type OfficialAscensionInput, type OfficialFlightNature, type OfficialRegulatoryRole } from "../../lib/flightCompletion";
import { createScopedOfficialAscensionDraft, parseScopedOfficialAscensionDraft } from "../../lib/officialAscensionDraft";
import { flightNatureRequiresExaminer, flightNatureRequiresInstructor } from "../../lib/officialAscensionQualifications";
import { formatAscensionDate, openAscensionDatePicker, parseAscensionDate } from "../../lib/officialAscensionDate";
import styles from "../../flight/complete/FlightComplete.module.css";

const ADD_BALLOON_VALUE = "__add_balloon__";
const MANUAL_BALLOON_VALUE = "__manual_balloon__";
const DRAFT_KEY = "balloon-companion-official-ascension-draft";

export type OfficialAscensionFormValues = {
  dateIso: string;
  balloonModel: string;
  balloonManufacturer: string;
  registration: string;
  departure: string;
  arrival: string;
  category: OfficialAscensionInput["category"] | "";
  pilotFunction: OfficialAscensionInput["pilotFunction"] | "";
  regulatoryRole: OfficialAscensionInput["regulatoryRole"];
  supervisedByFiB: OfficialAscensionInput["supervisedByFiB"];
  nightFlight: boolean | null;
  maximumAltitudeM: string;
  officialDurationMinutes: number | null;
  flightNature: OfficialFlightNature;
  takeoffCount: string;
  landingCount: string;
  instructorName: string;
  instructorLicenceNumber: string;
  examinerName: string;
  examinerLicenceNumber: string;
  observations: string;
};

export type OfficialAscensionFormMode = "CREATE" | "VALIDATE" | "EDIT";

type Props = { submissionError?: string | null; mode: OfficialAscensionFormMode; ascensionId?: string; title: string; subtitle?: string; backLabel: string; submitLabel: string; gpsDurationMinutes?: number; manualDateEntry?: boolean; nativeSubmit?: boolean; initialValues: OfficialAscensionFormValues; onCancel: (dirty: boolean) => void; onSubmit: (input: OfficialAscensionInput) => boolean | void | Promise<boolean | void> };

export default function OfficialAscensionForm({ submissionError, mode, ascensionId, title, subtitle, backLabel, submitLabel, gpsDurationMinutes, manualDateEntry = false, nativeSubmit = false, initialValues, onCancel, onSubmit }: Props) {
  const { phase: t, label, language } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const balloons = useBalloons();
  const [values, setValues] = useState(() => ({
    ...initialValues,
    maximumAltitudeM: initialValues.maximumAltitudeM === "" ? "" : String(roundJournalAltitudeMeters(Number(initialValues.maximumAltitudeM)) ?? ""),
  }));
  const [selectedBalloonId, setSelectedBalloonId] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(initialValues.officialDurationMinutes === null ? "" : String(initialValues.officialDurationMinutes));
  const [dirty, setDirty] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const restoredRef = useRef(false);
  const datePickerRef = useRef<HTMLInputElement>(null);
  const [dateText, setDateText] = useState<string | null>(null);

  const selectedBalloon = balloons.find(({ id }) => id === selectedBalloonId);
  const inferredBalloonId = useMemo(() => balloons.find(({ registration }) => registration === values.registration)?.id ?? "", [balloons, values.registration]);

  useEffect(() => {
    if (restoredRef.current) return;
    const timer = window.setTimeout(() => {
      if (restoredRef.current) return;
      restoredRef.current = true;
      const rawDraft = window.sessionStorage.getItem(DRAFT_KEY);
      const returnedId = window.sessionStorage.getItem(NEW_BALLOON_SELECTION_KEY);
      const draft = parseScopedOfficialAscensionDraft<OfficialAscensionFormValues>(rawDraft, pathname);
      if (draft) {
        setValues(draft.values);
        setDurationMinutes(draft.durationMinutes);
        setDirty(true);
      }
      window.sessionStorage.removeItem(DRAFT_KEY);
      setSelectedBalloonId(returnedId || "");
      window.sessionStorage.removeItem(NEW_BALLOON_SELECTION_KEY);
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    if (!hydrated || selectedBalloonId || !inferredBalloonId) return;
    const timer = window.setTimeout(() => setSelectedBalloonId(inferredBalloonId), 0);
    return () => window.clearTimeout(timer);
  }, [hydrated, inferredBalloonId, selectedBalloonId]);

  useEffect(() => { const protect = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); }; window.addEventListener("beforeunload", protect); return () => window.removeEventListener("beforeunload", protect); }, [dirty]);
  useEffect(() => {
    if (!selectedBalloon) return;
    const timer = window.setTimeout(() => setValues((current) => ({ ...current, ...officialFieldsForBalloon(selectedBalloon) })), 0);
    return () => window.clearTimeout(timer);
  }, [selectedBalloon]);

  const duration = durationMinutes === "" ? Number.NaN : Number(durationMinutes);
  const altitude = values.maximumAltitudeM === "" ? null : Number(values.maximumAltitudeM);
  const takeoffCount = values.takeoffCount === "" ? undefined : Number(values.takeoffCount);
  const landingCount = values.landingCount === "" ? undefined : Number(values.landingCount);
  const validAltitude = altitude === null || Number.isFinite(altitude) && altitude >= 0;
  const validMovements = (takeoffCount === undefined || Number.isInteger(takeoffCount) && takeoffCount >= 0) && (landingCount === undefined || Number.isInteger(landingCount) && landingCount >= 0);
  const supervisedPic = values.regulatoryRole === "PIC" && values.supervisedByFiB === true;
  const validPeople = (!(flightNatureRequiresInstructor(values.flightNature) || supervisedPic) || Boolean(values.instructorName.trim())) && (!flightNatureRequiresExaminer(values.flightNature) || Boolean(values.examinerName.trim()));
  const validRole = values.regulatoryRole !== null || mode === "EDIT" && Boolean(values.pilotFunction);
  const valid = Boolean(values.dateIso && values.balloonModel.trim() && values.registration.trim() && values.departure.trim() && values.arrival.trim() && values.category && values.pilotFunction && validRole && Number.isInteger(duration) && duration > 0 && validAltitude && validMovements && validPeople);

  const update = <K extends keyof OfficialAscensionFormValues>(key: K, value: OfficialAscensionFormValues[K]) => { setValues((current) => ({ ...current, [key]: value })); setDirty(true); };
  const chooseRegulatoryRole = (role: OfficialRegulatoryRole) => {
    setValues((current) => ({ ...current, regulatoryRole: role, pilotFunction: pilotFunctionForRegulatoryRole(role), supervisedByFiB: false }));
    setDirty(true);
  };
  const chooseBalloon = (id: string) => {
    if (id === ADD_BALLOON_VALUE) {
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(createScopedOfficialAscensionDraft(pathname, values, durationMinutes)));
      window.sessionStorage.setItem(NEW_BALLOON_RETURN_KEY, pathname);
      router.push("/more/profile/balloons/new");
      return;
    }
    if (id === MANUAL_BALLOON_VALUE) { setSelectedBalloonId(""); setDirty(true); return; }
    const balloon = balloons.find((item) => item.id === id);
    if (!balloon) return;
    setSelectedBalloonId(id);
    setValues((current) => ({ ...current, ...officialFieldsForBalloon(balloon) }));
    setDirty(true);
  };
  const submit = async () => {
    if (!valid || !values.category || !values.pilotFunction || isSubmitting) return;
    if (mode === "EDIT" && (!hydrated || !dirty || !ascensionId)) return;
    setIsSubmitting(true);
    const input: OfficialAscensionInput = { dateIso: values.dateIso, date: new Date(`${values.dateIso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }), balloonModel: values.balloonModel.trim(), ...(values.balloonManufacturer.trim() ? { balloonManufacturer: values.balloonManufacturer.trim() } : {}), registration: values.registration.trim().toUpperCase(), departure: values.departure.trim(), arrival: values.arrival.trim(), category: values.category, pilotFunction: values.pilotFunction, regulatoryRole: values.regulatoryRole, supervisedByFiB: values.regulatoryRole === null ? values.supervisedByFiB : values.regulatoryRole === "PIC" ? values.supervisedByFiB === true : false, nightFlight: values.nightFlight ?? false, maximumAltitudeM: roundJournalAltitudeMeters(altitude), officialDurationMinutes: duration, flightNature: values.flightNature, ...(takeoffCount === undefined ? {} : { takeoffCount }), ...(landingCount === undefined ? {} : { landingCount }), ...((flightNatureRequiresInstructor(values.flightNature) || supervisedPic) ? { instructor: { name: values.instructorName.trim(), ...(values.instructorLicenceNumber.trim() ? { licenceNumber: values.instructorLicenceNumber.trim() } : {}) } } : {}), ...(flightNatureRequiresExaminer(values.flightNature) ? { examiner: { name: values.examinerName.trim(), ...(values.examinerLicenceNumber.trim() ? { licenceNumber: values.examinerLicenceNumber.trim() } : {}) } } : {}), observations: values.observations.trim() };
    if (process.env.NODE_ENV === "development") console.debug("[OfficialAscensionForm] submit", { ascensionId, mode, isDirty: dirty, isValid: valid, isSubmitting: false });
    try {
      const succeeded = await onSubmit(input);
      if (succeeded !== false) setDirty(false);
    } finally {
      setIsSubmitting(false);
    }
  };
  const saveDisabled = !valid || isSubmitting || (mode === "EDIT" && (!hydrated || !dirty || !ascensionId));
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    console.debug("[OfficialAscensionForm] state", { ascensionId, mode, isDirty: dirty, isValid: valid, isSubmitting, disabled: saveDisabled });
  }, [ascensionId, dirty, isSubmitting, mode, saveDisabled, valid]);
  const moveToNextField = (event: KeyboardEvent<HTMLFormElement>) => { if (event.key !== "Enter" || event.shiftKey || event.target instanceof HTMLTextAreaElement) return; event.preventDefault(); const controls = [...event.currentTarget.querySelectorAll<HTMLElement>("input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])")]; const index = controls.indexOf(event.target as HTMLElement); controls[index + 1]?.focus(); };

  return <main className={styles.screen}><div className={styles.layout}>
    <button type="button" className={styles.backButton} onClick={() => onCancel(dirty)}><ChevronLeft size={18} aria-hidden="true" /> {backLabel}</button>
    <header className={styles.formHeader}><p className={styles.eyebrow}>{t("officialLog")}</p><h1 className={styles.title}>{title}</h1>{subtitle && <p className={styles.route}>{subtitle}</p>}{gpsDurationMinutes !== undefined && <p className={styles.gpsFact}>{t("gpsTime")} <strong>{gpsDurationMinutes} min</strong></p>}</header>
    {submissionError && <p role="alert" style={{ color: "var(--bc-danger)" }}>{label(submissionError)}</p>}
    <form id="official-ascension-form" className={styles.form} onSubmit={(event) => { event.preventDefault(); void submit(); }} onKeyDown={moveToNextField}>
      <label className={styles.wide}><span>{t("balloon")}</span><select value={selectedBalloonId || MANUAL_BALLOON_VALUE} onChange={(event) => chooseBalloon(event.target.value)}><option value={MANUAL_BALLOON_VALUE}>{t("logNoBalloon")}</option>{balloons.map((balloon) => <option key={balloon.id} value={balloon.id}>{balloonDisplayName(balloon)}</option>)}<option value={ADD_BALLOON_VALUE}>{t("logAddBalloon")}</option></select></label>
      <label><span>{t("registration")}</span><input autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={values.registration} readOnly={Boolean(selectedBalloon)} onChange={(e) => update("registration", e.target.value.toUpperCase())} /></label>
      <label><span>{t("balloonType")}</span><input value={values.balloonModel} readOnly={Boolean(selectedBalloon)} onChange={(e) => update("balloonModel", e.target.value)} /></label>
      <label><span>{t("flightDate")}</span>{manualDateEntry ? <span className={styles.manualDateField}>
        <input type="text" required autoComplete="off" inputMode="text" placeholder={t("selectDate")} aria-label={t("dateOfAscent")} title={t("datePlaceholder")} pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" maxLength={10}
          value={dateText ?? formatAscensionDate(values.dateIso)}
          onClick={() => openAscensionDatePicker(datePickerRef.current)}
          onKeyDown={(event) => { if (event.altKey && event.key === "ArrowDown") { event.preventDefault(); openAscensionDatePicker(datePickerRef.current); } }}
          onChange={(event) => { const text = event.target.value, iso = parseAscensionDate(text); setDateText(text); update("dateIso", iso ?? ""); event.target.setCustomValidity(text && !iso ? t("invalidDate") : ""); }}
          onBlur={() => { if (dateText === "" || dateText !== null && parseAscensionDate(dateText)) setDateText(null); }} />
        <span className={styles.manualDateCalendar}>
          <CalendarDays size={18} aria-hidden="true" />
          <input ref={datePickerRef} type="date" lang={language} tabIndex={-1} autoComplete="off" value={values.dateIso} aria-label={t("ascentCalendar")}
            onClick={() => openAscensionDatePicker(datePickerRef.current)}
            onChange={(event) => { setDateText(null); update("dateIso", event.target.value); const textInput = event.target.closest("label")?.querySelector('input[type="text"]'); if (textInput instanceof HTMLInputElement) textInput.setCustomValidity(""); }} />
        </span>
      </span> : <input type="date" required value={values.dateIso} aria-label={t("ascentDate")} onChange={(e) => update("dateIso", e.target.value)} />}</label>
      <label><span>{t("launchPlace")}</span><input value={values.departure} onChange={(e) => update("departure", e.target.value)} /></label>
      <label><span>{t("landingPlace")}</span><input value={values.arrival} onChange={(e) => update("arrival", e.target.value)} /></label>
      <label><span>{t("category")}</span><select value={values.category} onChange={(e) => update("category", e.target.value as typeof values.category)}><option value="">{t("select")}</option><option value="Libre à air chaud">{t("hotAirBalloon")}</option><option value="Libre à gaz">{t("gasBalloon")}</option></select></label>
      <label><span>{t("role")}</span><select value={values.regulatoryRole ?? (mode === "EDIT" && values.pilotFunction ? "LEGACY" : "")} onChange={(e) => { if (e.target.value && e.target.value !== "LEGACY") chooseRegulatoryRole(e.target.value as OfficialRegulatoryRole); }}><option value="">{t("select")}</option>{mode === "EDIT" && values.regulatoryRole === null && values.pilotFunction && <option value="LEGACY">{values.pilotFunction} {t("roleRequired")}</option>}<option value="PIC">{t("pic")}</option><option value="DUAL">{t("dual")}</option><option value="FI_B">{t("instructorRole")}</option><option value="FE_B">{t("examinerRole")}</option></select>{mode === "EDIT" && values.regulatoryRole === null && values.pilotFunction && <small>{t("specifyRole")}</small>}</label>
      {values.regulatoryRole === "PIC" && <label className={styles.wide}><span><input type="checkbox" checked={values.supervisedByFiB === true} onChange={(e) => update("supervisedByFiB", e.target.checked)} /> {t("supervised")}</span></label>}
      <label className={styles.wide}><span>{t("flightType")}</span><select value={values.flightNature} onChange={(e) => update("flightNature", e.target.value as OfficialFlightNature)}><option value="STANDARD">{t("standardFlight")}</option><option value="CAPTIVE">{t("tethered")}</option><option value="TRAINING_BPL">{t("training")}</option><option value="PROFICIENCY_CHECK_BPL">{t("bplCheck")}</option><option value="SKILL_TEST">{t("skillTest")}</option><option value="COMMERCIAL_TRAINING">{t("commercialTraining")}</option><option value="COMMERCIAL_PROFICIENCY_CHECK">{t("commercialCheck")}</option><option value="INSTRUCTION">{t("instruction")}</option></select></label>
      {(flightNatureRequiresInstructor(values.flightNature) || supervisedPic) && <><label><span>{supervisedPic ? t("supervisorName") : t("fiName")}</span><input required value={values.instructorName} onChange={(e) => update("instructorName", e.target.value)} /></label><label><span>{supervisedPic ? t("supervisorNumber") : t("fiNumber")} <small>{t("logOptional")}</small></span><input autoCorrect="off" spellCheck={false} value={values.instructorLicenceNumber} onChange={(e) => update("instructorLicenceNumber", e.target.value)} /></label></>}
      {flightNatureRequiresExaminer(values.flightNature) && <><label><span>{t("feName")}</span><input required value={values.examinerName} onChange={(e) => update("examinerName", e.target.value)} /></label><label><span>{t("feNumber")} <small>{t("logOptional")}</small></span><input autoCorrect="off" spellCheck={false} value={values.examinerLicenceNumber} onChange={(e) => update("examinerLicenceNumber", e.target.value)} /></label></>}
      <label><span>{t("takeoffs")} <small>{t("logOptional")}</small></span><input inputMode="numeric" pattern="[0-9]*" value={values.takeoffCount} onChange={(e) => update("takeoffCount", e.target.value.replace(/\D/g, ""))} /></label><label><span>{t("landings")} <small>{t("logOptional")}</small></span><input inputMode="numeric" pattern="[0-9]*" value={values.landingCount} onChange={(e) => update("landingCount", e.target.value.replace(/\D/g, ""))} /></label>
      <label><span>{t("loggedTime")}</span><span className={styles.suffixedInput}><input inputMode="numeric" pattern="[0-9]*" value={durationMinutes} onChange={(e) => { setDurationMinutes(e.target.value.replace(/\D/g, "")); setDirty(true); }} /><span>min</span></span></label>
      <label><span>{t("altitudeReached")} <small>{t("logOptional")}</small></span><span className={styles.suffixedInput}><input type="number" min="0" step="1" inputMode="numeric" value={values.maximumAltitudeM} onChange={(e) => update("maximumAltitudeM", e.target.value.replace(/\D/g, ""))} /><span>m</span></span></label>
      <label><span>{t("nightFlight")} <small>{t("logOptional")}</small></span><select value={values.nightFlight === true ? "yes" : values.nightFlight === false ? "no" : ""} onChange={(e) => update("nightFlight", e.target.value === "" ? null : e.target.value === "yes")}><option value="">{t("unspecified")}</option><option value="no">{t("no")}</option><option value="yes">{t("yes")}</option></select></label>
      <label className={styles.wide}><span>{t("observations")}</span><textarea value={values.observations} onChange={(e) => update("observations", e.target.value)} /></label>
    </form>
    <div className={styles.formActions}><button type="button" onClick={() => onCancel(dirty)}>{t("cancel")}</button><button type={nativeSubmit ? "submit" : "button"} form={nativeSubmit ? "official-ascension-form" : undefined} disabled={saveDisabled} onClick={nativeSubmit ? undefined : () => void submit()}>{submitLabel}</button></div>
  </div></main>;
}
