"use client";

import { useEffect, useState } from "react";
import type { RecordedFlight } from "../../lib/recordedFlight.ts";
import { finishLegacyFlight, readLegacyFlight } from "../../lib/auth/legacyFlightRecovery.ts";

export default function LegacyFlightRecovery({ onFinished }: { onFinished?: () => void }) {
  const [flight, setFlight] = useState<RecordedFlight | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void readLegacyFlight(window.indexedDB).then(value => {
      if (current) setFlight(value);
    }).catch(() => {
      if (current) setMessage("Impossible de vérifier les anciens vols locaux. Réessayez après réouverture.");
    });
    return () => { current = false; };
  }, []);

  if (!flight && !message) return null;
  return <section className="mt-4 text-sm" aria-label="Récupération d’un ancien vol">
    {flight && <>
      <p>Ancien vol local du {new Date(flight.startedAt).toLocaleDateString("fr-FR")} · {flight.points.length} points.</p>
      <p>La trace sera conservée sur cet appareil jusqu’au dernier point enregistré.</p>
      <button type="button" className="mt-2 rounded-xl border px-4 py-2" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          await finishLegacyFlight(window.indexedDB, flight);
          setFlight(null);
          setMessage("Vol finalisé localement. Vous pourrez choisir de l’importer depuis Plus → Synchronisation Cloud.");
          onFinished?.();
        } catch {
          setMessage("Finalisation impossible. Le vol original est conservé. Vérifiez les autres onglets puis réessayez.");
        } finally {
          setBusy(false);
        }
      }}>Finaliser l’ancien vol local</button>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
