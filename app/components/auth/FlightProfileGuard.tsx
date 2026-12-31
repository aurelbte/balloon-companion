"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { useBalloonAuth } from "../../contexts/AuthContext";
import { useFlightRuntime } from "../../contexts/FlightRuntimeContext";

// Observe the existing runtime without changing acquisition or persistence.
export default function FlightProfileGuard({ children }: { children: ReactNode }) {
  const { tracking } = useFlightRuntime();
  const { setFlightProtected } = useBalloonAuth();
  const pathname = usePathname();
  const protectedFlight = !tracking.storageReady || tracking.isTracking ||
    tracking.activeFlight !== null || tracking.recoverableFlight !== null;

  useLayoutEffect(() => {
    setFlightProtected(protectedFlight);
  }, [protectedFlight, setFlightProtected]);

  if (protectedFlight && (pathname === "/auth" || pathname.startsWith("/auth/"))) {
    return <main className="p-6">
      <p>Terminez ou récupérez le vol local avant de changer de profil.</p>
      <Link href="/flight">Retour au vol</Link>
    </main>;
  }
  return children;
}
