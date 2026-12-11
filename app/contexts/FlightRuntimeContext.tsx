"use client";

import {
  createContext,
  useContext,
  useEffect,
  type ReactNode,
} from "react";
import { GPS_LOCAL_PREVIEW } from "../lib/gpsLocalPreview";
import { useFlightTracking } from "../hooks/useFlightTracking";
import { useGeolocation } from "../hooks/useGeolocation";
import { useWakeLock } from "../hooks/useWakeLock";

type FlightRuntimeValue = {
  geolocation: ReturnType<typeof useGeolocation>;
  tracking: ReturnType<typeof useFlightTracking>;
};

const FlightRuntimeContext = createContext<FlightRuntimeValue | null>(null);

export function FlightRuntimeProvider({ children }: { children: ReactNode }) {
  const tracking = useFlightTracking();
  const geolocation = useGeolocation({
    enableHighAccuracy: true,
    maximumAge: 1000,
    timeout: 10000,
    enableDevelopmentTestMode: true,
    onAcquisition: tracking.acceptGpsEvent,
    onGpsLifecycle: GPS_LOCAL_PREVIEW ? tracking.acceptGpsLifecycle : undefined,
    recoverSilentWatch: true,
  });
  useWakeLock(tracking.isTracking);

  const { getGpsDiagnostics } = tracking;
  useEffect(() => {
    const report = (event: Event) => {
      const receive = (event as CustomEvent<unknown>).detail;
      if (typeof receive === "function") receive(getGpsDiagnostics());
    };
    window.addEventListener("bc:gps-diagnostics", report);
    return () => window.removeEventListener("bc:gps-diagnostics", report);
  }, [getGpsDiagnostics]);

  return (
    <FlightRuntimeContext.Provider value={{ geolocation, tracking }}>
      {children}
    </FlightRuntimeContext.Provider>
  );
}

export function useFlightRuntime(): FlightRuntimeValue {
  const value = useContext(FlightRuntimeContext);
  if (!value) {
    throw new Error(
      "useFlightRuntime doit être utilisé dans FlightRuntimeProvider",
    );
  }
  return value;
}
