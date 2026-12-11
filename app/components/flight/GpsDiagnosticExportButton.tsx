"use client";

import { useState } from "react";
import { useFlightRuntime } from "../../contexts/FlightRuntimeContext";
import { GPS_LOCAL_PREVIEW } from "../../lib/gpsLocalPreview";

export default function GpsDiagnosticExportButton({ flightId }: { flightId?: string }) {
  const { tracking } = useFlightRuntime();
  const [message, setMessage] = useState<string | null>(null);

  if (!GPS_LOCAL_PREVIEW) return null;

  async function exportReport() {
    setMessage(null);
    const report = tracking.getGpsDiagnosticReport(flightId);
    if (!report) {
      setMessage("Aucun diagnostic GPS disponible pour ce vol.");
      return;
    }
    const name = `balloon-companion-diagnostics-gps-${new Date(report.diagnosticsStartedAt).toISOString().slice(0, 10)}.json`;
    const file = new File([JSON.stringify({ ...report, exportedAt: Date.now() }, null, 2)], name, { type: "application/json" });
    const data = { files: [file], title: "Diagnostics GPS Balloon Companion" };
    if (navigator.share && navigator.canShare?.(data)) {
      try {
        await navigator.share(data);
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  return (
    <div>
      <button type="button" onClick={() => void exportReport()} className="min-h-11 rounded-xl border border-[var(--bc-border)] px-3 text-sm font-semibold">
        Exporter les diagnostics GPS
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
