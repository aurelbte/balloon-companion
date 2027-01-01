"use client";

import { useLanguage } from "../../contexts/LanguageContext";
import { useEffect, useState } from "react";
import type { RecordedFlight } from "../../lib/recordedFlight.ts";
import { finishLegacyFlight, readLegacyFlight } from "../../lib/auth/legacyFlightRecovery.ts";

export default function LegacyFlightRecovery({ onFinished }: { onFinished?: () => void }) {
  const { auth, formats } = useLanguage();
  const [flight, setFlight] = useState<RecordedFlight | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"readFailed" | "finished" | "finishFailed" | null>(null);

  useEffect(() => {
    let current = true;
    void readLegacyFlight(window.indexedDB).then(value => {
      if (current) setFlight(value);
    }).catch(() => {
      if (current) setMessage("readFailed");
    });
    return () => { current = false; };
  }, []);

  if (!flight && !message) return null;
  return <section className="mt-4 text-sm" aria-label={auth("recover")}>
    {flight && <>
      <p>{auth(formats.one(flight.points.length) ? "legacyOne" : "legacyOther", { date: formats.date.format(flight.startedAt), count: flight.points.length })}</p>
      <p>{auth("preserve")}</p>
      <button type="button" className="mt-2 rounded-xl border px-4 py-2" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          await finishLegacyFlight(window.indexedDB, flight);
          setFlight(null);
          setMessage("finished");
          onFinished?.();
        } catch {
          setMessage("finishFailed");
        } finally {
          setBusy(false);
        }
      }}>{auth("finish")}</button>
    </>}
    {message && <p role="status">{auth(message)}</p>}
  </section>;
}
