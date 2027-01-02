"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { useEffect, useRef, useState } from "react";
import { buildGeneratedFlightTitle, editableFlightLocations } from "../../lib/journalFlightTitle";
import type { JournalFlight } from "../../lib/journalMockData";

type RenameFlightDialogProps = {
  flight: JournalFlight;
  initialName: string;
  returnFocusTo: HTMLElement | null;
  onCancel: () => void;
  onConfirm: (name: string) => void;
  onRestoreAutomatic?: () => void;
};

export default function RenameFlightDialog({
  flight,
  initialName,
  returnFocusTo,
  onCancel,
  onConfirm,
  onRestoreAutomatic,
}: RenameFlightDialogProps) {
  const { phase: t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const initial = editableFlightLocations(flight, initialName);
  const [departure, setDeparture] = useState(initial.departure);
  const [arrival, setArrival] = useState(initial.arrival);
  const changed = departure.trim() !== initial.departure || arrival.trim() !== initial.arrival;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    inputRef.current?.focus();
    inputRef.current?.select();
    return () => {
      if (dialog.open) dialog.close();
      returnFocusTo?.focus();
    };
  }, [returnFocusTo]);

  return (
    <dialog
      ref={dialogRef}
      className="m-auto w-[min(92vw,420px)] rounded-[24px] border border-[var(--bc-border)] bg-[var(--bc-background-elevated)] p-5 text-[var(--bc-text-primary)] shadow-[var(--bc-shadow-high)] backdrop:bg-[rgb(3_10_19_/_78%)]"
      aria-labelledby="rename-flight-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id="rename-flight-title" className="text-xl font-semibold tracking-tight">{t("editFlight")}</h2>
      {initial.legacyTitle && <p className="mt-3 break-words text-sm">{t("currentTitle")} {initial.legacyTitle}</p>}
      <label className="mt-4 block text-sm font-semibold">
        {t("start")}
        <input ref={inputRef} value={departure} onChange={event => setDeparture(event.target.value)}
          className="mt-1 min-h-12 w-full rounded-2xl border border-[var(--bc-border)] bg-[var(--bc-surface)] px-3 text-base" />
      </label>
      <label className="mt-3 block text-sm font-semibold">
        {t("arrivalPlace")}
        <input value={arrival} onChange={event => setArrival(event.target.value)}
          className="mt-1 min-h-12 w-full rounded-2xl border border-[var(--bc-border)] bg-[var(--bc-surface)] px-3 text-base" />
      </label>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancel} className="min-h-12 rounded-full border border-[var(--bc-border)] bg-[var(--bc-surface)] px-4 text-sm font-semibold">{t("cancel")}</button>
        <button type="button" disabled={!departure.trim() || !arrival.trim() || !changed} onClick={() => onConfirm(buildGeneratedFlightTitle({ departure, arrival }))} className="min-h-12 rounded-full bg-[var(--bc-accent)] px-4 text-sm font-semibold text-[var(--bc-accent-foreground)] disabled:opacity-45">{t("save")}</button>
      </div>
      {onRestoreAutomatic && <button type="button" onClick={onRestoreAutomatic} className="mt-3 min-h-11 w-full rounded-full px-4 text-sm font-semibold text-[var(--bc-accent)]">{t("restoreNames")}</button>}
    </dialog>
  );
}
