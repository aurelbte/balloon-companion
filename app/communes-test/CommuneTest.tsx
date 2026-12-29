"use client";

import { useState, type FormEvent } from "react";
import { createCommuneLookup, type CommuneMetrics, type Identification } from "../lib/communePrototype";

const reasons = {
  "invalid-fix": "Coordonnées ou précision invalides.",
  outside: "Point hors des zones du prototype.",
  boundary: "Limite trop proche compte tenu de la précision.",
  overlap: "Plusieurs communes recouvrent le point.",
  gap: "Aucun polygone communal à cet emplacement.",
  unavailable: "Extrait indisponible ou intégrité non vérifiée.",
};
const sources = {
  none: "Aucune lecture", memory: "Mémoire", indexeddb: "IndexedDB", network: "Réseau", pending: "Lecture partagée",
};

export default function CommuneTest() {
  const [lookup] = useState(() => createCommuneLookup());
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ result: Identification; metrics: CommuneMetrics } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const number = (name: string) => {
      const raw = String(data.get(name) ?? "").trim().replace(",", ".");
      return raw ? Number(raw) : NaN;
    };
    const metrics: CommuneMetrics = { source: "none", persisted: false, bytes: 0, loadMs: 0, searchMs: 0 };
    setBusy(true);
    setReport(null);
    try {
      const result = await lookup({ latitude: number("lat"), longitude: number("lon"), accuracy: number("accuracy") }, "fr5", metrics);
      setReport({ result, metrics });
    } finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-lg space-y-5 px-4 py-8">
    <h1 className="text-xl font-semibold">Test d’identification communale</h1>
    <p className="text-sm">Lille et Bondues · France 5 m<br />Courtrai · CadGIS<br />Marrakech · Morocco Communes</p>
    <form className="grid gap-3" onSubmit={submit}>
      {([["lat", "Latitude", "50.70196"], ["lon", "Longitude", "3.09497"], ["accuracy", "Précision GPS (m)", "10"]] as const)
        .map(([name, label, initial]) => <label key={name} className="grid gap-1 text-sm font-medium">
          {label}
          <input name={name} required inputMode="text" autoComplete="off" defaultValue={initial}
            className="min-h-12 rounded-xl border border-[var(--bc-border)] bg-transparent px-3 text-base" />
        </label>)}
      <button disabled={busy} className="min-h-12 rounded-xl bg-[var(--bc-accent)] font-semibold text-[var(--bc-accent-foreground)]">
        {busy ? "Recherche…" : "Identifier la commune"}
      </button>
    </form>
    {report && <section role="status" className="space-y-3 rounded-xl border border-[var(--bc-border)] p-4">
      <h2 className="font-semibold">{report.result.status === "identified"
        ? report.result.name + " · " + report.result.code : reasons[report.result.reason]}</h2>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt>Chargement</dt><dd>{report.metrics.loadMs.toFixed(2)} ms</dd>
        <dt>Recherche</dt><dd>{report.metrics.searchMs.toFixed(3)} ms</dd>
        <dt>Volume reçu</dt><dd>{report.metrics.bytes.toLocaleString("fr-FR")} octets</dd>
        <dt>Source</dt><dd>{sources[report.metrics.source]}</dd>
        <dt>Cache IndexedDB</dt><dd>{report.metrics.source === "none" ? "Non sollicité"
          : report.metrics.persisted ? "Disponible" : "Non confirmé"}</dd>
      </dl>
      <p className="text-xs">Volume du fichier décodé reçu par le navigateur, hors compression HTTP.</p>
    </section>}
  </main>;
}
