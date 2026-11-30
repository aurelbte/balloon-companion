"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import type { StoredFlightPreparationV2 } from "../lib/flightStorage";
import { loadPreparationDraft } from "../lib/preparationDraftStorage";
import { PREPARATION_SESSION_CHANGED_EVENT } from "../lib/preparationSession";
import { DATA_SCOPE_CHANGED_EVENT } from "../lib/auth/dataScopeRuntime";
import NavigationBar from "../components/NavigationBar";
import { formatInTimeZone } from "../lib/timeZone.ts";
import Button from "../components/Button";

function subscribePreparation(refresh: () => void) {
  const events = [DATA_SCOPE_CHANGED_EVENT, PREPARATION_SESSION_CHANGED_EVENT, "storage", "pageshow", "focus"];
  events.forEach((event) => window.addEventListener(event, refresh));
  return () => events.forEach((event) => window.removeEventListener(event, refresh));
}
function preparationSnapshot(): string | null {
  const preparation = loadPreparationDraft();
  return preparation ? JSON.stringify(preparation) : null;
}
const serverSnapshot = () => null;

export default function BriefingPage() {
  const snapshot = useSyncExternalStore(subscribePreparation, preparationSnapshot, serverSnapshot);
  const preparation = useMemo<StoredFlightPreparationV2 | null>(() => snapshot ? JSON.parse(snapshot) : null, [snapshot]);

  // No persisted preparation is restored without current session authority.
  if (!preparation) {
    return (
      <main className="min-h-screen px-4 pb-28 pt-6 sm:px-6">
        <div className="mx-auto w-full max-w-md">
          <header className="mb-7">
            <p
              className="mb-2 text-sm font-semibold uppercase tracking-[0.2em]"
              style={{ color: "var(--bc-accent)" }}
            >
              Briefing
            </p>

            <h1 className="text-3xl font-bold tracking-tight">
              Aucune préparation en cours
            </h1>

            <p
              className="mt-2 text-base"
              style={{ color: "var(--bc-text-secondary)" }}
            >
              Veuillez commencer une préparation de vol pour accéder au briefing.
            </p>
          </header>

          <div className="mb-7">
            <Button href="/prepare">Préparer un vol</Button>
          </div>
        </div>

        <NavigationBar activeItem="Prépa" />
      </main>
    );
  }

  return (
    <main className="min-h-screen px-4 pb-28 pt-6 sm:px-6">
      <div className="mx-auto w-full max-w-md">
        {/* En-tête - Style dossier officiel */}
        <header className="mb-8">
          <div
            className="mb-6 rounded-lg border p-6"
            style={{
              background: "var(--bc-surface)",
              borderColor: "var(--bc-border)",
            }}
          >
            <p
              className="text-xs font-bold uppercase tracking-[0.3em] letter-spacing"
              style={{ color: "var(--bc-accent)" }}
            >
              ✈ DOSSIER DE VOL
            </p>

            <h1 className="mt-4 text-4xl font-black tracking-tight">
              Briefing
            </h1>

            <div className="mt-6 space-y-2 border-t border-gray-700 pt-4">
              <div className="flex justify-between">
                <span
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--bc-text-muted)" }}
                >
                  Terrain
                </span>
                <span
                  className="font-semibold"
                  style={{ color: "var(--bc-text-primary)" }}
                >
                  {(preparation.launchSite?.name ?? preparation.unresolvedLaunchSiteName) || "À renseigner"}
                </span>
              </div>
              <div className="flex justify-between">
                <span
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--bc-text-muted)" }}
                >
                  Date & Heure
                </span>
                <span
                  className="font-semibold"
                  style={{ color: "var(--bc-text-primary)" }}
                >
                  {preparation.departureTime
                    ? `${formatInTimeZone(preparation.departureTime, preparation.launchTimeZone, { day: "numeric", month: "long", year: "numeric" })} · ${formatInTimeZone(preparation.departureTime, preparation.launchTimeZone, { hour: "2-digit", minute: "2-digit" })}`
                    : "À renseigner"}
                </span>
              </div>
              <div className="flex justify-between">
                <span
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--bc-text-muted)" }}
                >
                  Ballon
                </span>
                <span
                  className="font-semibold"
                  style={{ color: "var(--bc-text-primary)" }}
                >
                  {preparation.balloonName || "À renseigner"}
                </span>
              </div>
              <div className="flex justify-between">
                <span
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--bc-text-muted)" }}
                >
                  Durée
                </span>
                <span
                  className="font-semibold"
                  style={{ color: "var(--bc-text-primary)" }}
                >
                  {preparation.durationMinutes === null ? "À renseigner" : `${preparation.durationMinutes} min`}
                </span>
              </div>
              <div className="flex justify-between">
                <span
                  className="text-xs font-semibold uppercase tracking-wider"
                  style={{ color: "var(--bc-text-muted)" }}
                >
                  Modèle météo
                </span>
                <span
                  className="font-semibold"
                  style={{ color: "var(--bc-text-primary)" }}
                >
                  {preparation.weatherModel || "À renseigner"}
                </span>
              </div>
            </div>
          </div>

          <Link
            href="/prepare"
            className="inline-block text-xs font-semibold"
            style={{ color: "var(--bc-accent)" }}
          >
            ↑ Modifier la préparation
          </Link>
        </header>

        <section
          className="mb-8 rounded-lg border p-4"
          aria-labelledby="briefing-weather-title"
          style={{ background: "var(--bc-surface)", borderColor: "var(--bc-border)" }}
        >
          <h2 id="briefing-weather-title" className="text-lg font-bold">
            Météo non disponible dans ce briefing
          </h2>
          <p className="mt-2 text-sm" style={{ color: "var(--bc-text-secondary)" }}>
            Consultez les prévisions, leurs horaires et les avertissements sur la carte de préparation.
            Aucun indice de confiance n’est calculé ici.
          </p>
        </section>

        {/* Actions */}
        <div className="mb-7 flex flex-col gap-3">
          {/* Bouton secondaire */}
          <Link href="/prepare" className="w-full">
            <button
              className="w-full rounded-lg border px-6 py-4 text-center font-bold uppercase tracking-wider transition-colors"
              style={{
                background: "transparent",
                borderColor: "var(--bc-border)",
                color: "var(--bc-text-primary)",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "var(--bc-surface)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "transparent";
              }}
            >
              ← Retour à la préparation
            </button>
          </Link>

          {/* Bouton principal actif */}
          <Link href="/map" className="w-full">
            <button
              className="w-full rounded-lg border px-6 py-4 text-center font-bold uppercase tracking-wider transition-colors"
              style={{
                background: "var(--bc-accent)",
                borderColor: "var(--bc-accent)",
                color: "var(--bc-accent-foreground)",
                boxShadow: "var(--bc-shadow-action)",
              }}
            >
              Voir la carte →
            </button>
          </Link>
        </div>
      </div>

      <NavigationBar activeItem="Prépa" />
    </main>
  );
}
