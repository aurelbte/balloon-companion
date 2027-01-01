"use client";

import type { translator } from "../lib/i18n/messages.ts";
import { LanguageProvider, useLanguage, LanguageSelector } from "./LanguageContext.tsx";
import ProfileChoice from "../components/auth/ProfileChoice";
import { TERRAIN_LOCAL_PREVIEW } from "../lib/terrainLocalPreview.ts";
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { clearLocalAuthSession, restoreAuthSnapshot, saveLocalAuthSession } from "../lib/auth/session.ts";
import { SupabaseAuthProvider } from "../lib/auth/supabaseAuthProvider.ts";
import type { AuthCredentials, AuthSnapshot, SignUpInput } from "../lib/auth/types.ts";
import { UNKNOWN_AUTH_SNAPSHOT } from "../lib/auth/types.ts";
import { createBrowserSupabaseClient } from "../lib/supabase/client.ts";
import type { PendingLocalDataMigration } from "../lib/auth/dataScope.ts";
import { getOrCreateDeviceIdentity } from "../lib/auth/deviceIdentity.ts";
import { saveLocalDataMigrationDecision, type LocalDataMigrationDecision } from "../lib/auth/localDataMigrationDecision.ts";
import type { LocalDataMigrationState } from "../lib/auth/localDataMigration.ts";
import { migrateGuestAndLegacyToUser, resolvePilotQualificationsProfileConflict, type GuestToUserMigrationCollision, type GuestToUserMigrationReport } from "../lib/auth/guestToUserMigration.ts";
import { DATA_SCOPE_CHANGED_EVENT, setRuntimeAuthSnapshot, setIsolatedPreviewScopeActive } from "../lib/auth/dataScopeRuntime.ts";
import { isIsolatedAuthCallbackPath } from "../lib/auth/authCallbackPath.ts";
import { readPilotQualificationsProfileFromCloud } from "../lib/pilotQualificationsCloudReader.ts";
import { persistPilotQualificationsB6Choice } from "../lib/pilotQualificationsB6Persistence.ts";
import { BrowserCloudSyncIssueRepository } from "../lib/cloudSyncBrowser.ts";
import { CLOUD_SYNC_REPAIR_REQUESTED_EVENT } from "../lib/cloudSyncRepairEvent.ts";

type Notice = (t: ReturnType<typeof translator<"more">>) => string;

type AuthContextValue = AuthSnapshot & Readonly<{
  signUp(input: SignUpInput): Promise<string>;
  signIn(input: AuthCredentials): Promise<void>;
  signOut(): Promise<void>;
  confirmEmail(code?: string): Promise<boolean>;
  requestPasswordReset(email: string): Promise<void>;
  recoverPassword(code: string, password: string): Promise<void>;
  pendingLocalDataMigration: PendingLocalDataMigration | null;
  localDataImportNotice: string | null;
  localDataImportState: GuestToUserMigrationReport["state"] | null;
  localDataImportReviewPending: boolean;
  decideReviewedLocalDataImport(decision: LocalDataMigrationDecision): boolean;
  decideLocalDataMigration(decision: LocalDataMigrationDecision): void;
  localDataMigrationState: LocalDataMigrationState | null;
  localDataMigrationCollisions: readonly GuestToUserMigrationCollision[];
  resolvePilotQualificationsConflict(conflictId: string, strategy: "DEVICE" | "CLOUD"): Promise<boolean>;
  refreshHistoricalInventory(): void;
  flightProtected: boolean;
  setFlightProtected(active: boolean): void;
  protectFlightStart(start: () => Promise<boolean>): Promise<boolean>;
}>;

const AuthContext = createContext<AuthContextValue | null>(null);

const guestPreviewSnapshot: AuthSnapshot = { state: "SIGNED_OUT", user: null };
const rejectPreviewAuth = async (): Promise<never> => {
  throw new Error("Authentification désactivée dans la Preview Terrain locale");
};

const guestPreviewAuth: AuthContextValue = {
  ...guestPreviewSnapshot,
  refreshHistoricalInventory: () => undefined,
  flightProtected: false,
  setFlightProtected: () => undefined,
  protectFlightStart: start => start(),
  signIn: rejectPreviewAuth,
  signUp: rejectPreviewAuth,
  signOut: rejectPreviewAuth,
  confirmEmail: async () => false,
  requestPasswordReset: rejectPreviewAuth,
  recoverPassword: rejectPreviewAuth,
  pendingLocalDataMigration: null,
  localDataImportNotice: null,
  localDataImportState: null,
  localDataImportReviewPending: false,
  decideReviewedLocalDataImport: () => false,
  decideLocalDataMigration: () => undefined,
  localDataMigrationState: null,
  localDataMigrationCollisions: [],
  resolvePilotQualificationsConflict: async () => false,
};

function GuestPreviewAuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  setRuntimeAuthSnapshot(guestPreviewSnapshot);
  setIsolatedPreviewScopeActive(true);
  return <AuthContext.Provider value={guestPreviewAuth}>{children}</AuthContext.Provider>;
}

type ProviderProps = Readonly<{ children: React.ReactNode; authChildren?: React.ReactNode }>;

export function BalloonAuthProvider({ children, authChildren }: ProviderProps) {
  if (TERRAIN_LOCAL_PREVIEW) return <GuestPreviewAuthProvider>{children}</GuestPreviewAuthProvider>;
  // Call the normal provider as a component so preview never initializes Supabase.
  return <ConnectedAuthProvider authChildren={authChildren}>{children}</ConnectedAuthProvider>;
}

function ConnectedAuthProvider({ children, authChildren }: ProviderProps) {
  const client = useMemo(() => createBrowserSupabaseClient(), []);
  const provider = useMemo(() => new SupabaseAuthProvider(client), [client]);
  const pathname = usePathname();
  const [snapshot, setSnapshot] = useState<AuthSnapshot>(UNKNOWN_AUTH_SNAPSHOT);
  const [localDataImportState, setLocalDataImportState] = useState<GuestToUserMigrationReport["state"] | null>(null);
  const [importNotice, setImportNotice] = useState<Readonly<{ userId: string; message: Notice }> | null>(null);
  const [pendingLocalDataMigration, setPendingLocalDataMigration] = useState<PendingLocalDataMigration | null>(null);
  const [localDataMigrationState, setLocalDataMigrationState] = useState<LocalDataMigrationState | null>(null);
  const [localDataMigrationCollisions, setLocalDataMigrationCollisions] = useState<readonly GuestToUserMigrationCollision[]>([]);
  const [reviewedLocalDataImport, setReviewedLocalDataImport] = useState<Readonly<{ userId: string; deviceId: string; manifestId: string }> | null>(null);
  const [localDataImportRetry, setLocalDataImportRetry] = useState(0);
  const [dataReadyUserId, setDataReadyUserId] = useState<string | null>(null);
  const approvedImport = useRef<{ userId: string; manifestId: string } | null>(null);
  const authRevision = useRef(0);
  const [profileRevision, setProfileRevision] = useState(0);
  const explicitAction = useRef<number | null>(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [flightProtected, setFlightProtectedState] = useState(false);
  const flightProtectedRef = useRef(false);
  const deferredProfile = useRef<AuthSnapshot | null>(null);
  const snapshotRef = useRef(snapshot);
  const authRevalidationRef = useRef<Promise<void> | null>(null);
  useEffect(() => { snapshotRef.current = snapshot; }, [snapshot]);
  const authPath = pathname === "/auth" || pathname.startsWith("/auth/");
  const isolatedAuthCallback = !flightProtected && isIsolatedAuthCallbackPath(pathname);
  const effectiveSnapshot = isolatedAuthCallback ? UNKNOWN_AUTH_SNAPSHOT : snapshot;
  const migrationUserId = snapshot.state === "SIGNED_IN" || snapshot.state === "OFFLINE_SESSION" ? snapshot.user?.id ?? null : null;
  const localDataImportNotice = !isolatedAuthCallback && importNotice?.userId === migrationUserId ? importNotice.message : null;
  setRuntimeAuthSnapshot(effectiveSnapshot);

  useEffect(() => { window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT)); }, [snapshot]);

  const applyRestored = useCallback((restored: AuthSnapshot, voluntaryLogout = false) => {
    const current = snapshotRef.current;
    if (restored.state === "UNKNOWN") {
      if (current.user) restored = { state: "OFFLINE_SESSION", user: current.user };
      else {
        setRestoreFailed(true);
        return;
      }
    }
    if (restored.state === "SIGNED_OUT" && !voluntaryLogout && current.user) {
      deferredProfile.current = null;
      restored = { state: "OFFLINE_SESSION", user: current.user };
    }
    const differentProfile = current.user?.id !== restored.user?.id;
    if (flightProtectedRef.current && differentProfile) {
      // Keep the original local namespace and stop authenticated cloud work.
      deferredProfile.current = restored;
      if (current.user) {
        const offline: AuthSnapshot = { state: "OFFLINE_SESSION", user: current.user };
        snapshotRef.current = offline;
        setRuntimeAuthSnapshot(offline);
        setSnapshot(offline);
      }
      return;
    }
    if (restored.state !== "OFFLINE_SESSION") deferredProfile.current = null;
    setRestoreFailed(false);
    if (differentProfile) {
      setProfileRevision(value => value + 1);
      approvedImport.current = null;
      setReviewedLocalDataImport(null);
      setLocalDataImportState(null);
      setDataReadyUserId(null);
    }
    if (restored.state === "SIGNED_IN" && restored.user) {
      saveLocalAuthSession(window.localStorage, restored.user);
    } else if (voluntaryLogout) {
      clearLocalAuthSession(window.localStorage);
    }
    snapshotRef.current = restored;
    setRuntimeAuthSnapshot(restored);
    setSnapshot(restored);
  }, []);

  const setFlightProtected = useCallback((active: boolean) => {
    flightProtectedRef.current = active;
    setFlightProtectedState(active);
    if (!active && deferredProfile.current) {
      authRevision.current++;
      applyRestored(deferredProfile.current);
    }
  }, [applyRestored]);

  const protectFlightStart = useCallback(async (start: () => Promise<boolean>) => {
    if (flightProtectedRef.current || explicitAction.current !== null) return false;
    setFlightProtected(true);
    let started = false;
    try {
      started = await start();
      return started;
    } finally {
      // After a successful local commit, FlightProfileGuard releases the lock on completion.
      if (!started) setFlightProtected(false);
    }
  }, [setFlightProtected]);

  const restore = useCallback(async (isMounted: () => boolean) => {
    if (explicitAction.current !== null) return;
    const revision = ++authRevision.current;
    const isCurrent = () => isMounted() && revision === authRevision.current;
    try {
      const restored = await restoreAuthSnapshot({
        provider, storage: window.localStorage, online: navigator.onLine, isCurrent,
        timeoutMs: 8_000, persist: false,
      });
      if (isCurrent()) applyRestored(restored);
    } catch {
      if (isCurrent()) setRestoreFailed(true);
    }
  }, [provider, applyRestored]);

  useEffect(() => {
    if (isolatedAuthCallback) return;
    let active = true;
    void restore(() => active);
    return () => { active = false; };
  }, [isolatedAuthCallback, pathname, restore, restoreAttempt]);

  useEffect(() => {
    if (isolatedAuthCallback) return;
    let active = true;
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (!active || explicitAction.current !== null) return;
      if (event === "SIGNED_OUT") {
        authRevision.current++;
        applyRestored({ state: "SIGNED_OUT", user: null });
      } else if (event === "SIGNED_IN" && session &&
        (session.user.id !== snapshotRef.current.user?.id || snapshotRef.current.state === "OFFLINE_SESSION")) {
        // Do not call Supabase from inside its authentication callback.
        const revision = ++authRevision.current;
        if (snapshotRef.current.user) applyRestored({ state: "OFFLINE_SESSION", user: snapshotRef.current.user });
        setTimeout(() => {
          if (active && revision === authRevision.current) void restore(() => active);
        }, 0);
      }
    });
    const revalidate = () => {
      const current = snapshotRef.current;
      if (current.state !== "OFFLINE_SESSION" || !current.user || !navigator.onLine || authRevalidationRef.current) return;
      const operation = restore(() => active)
        .finally(() => { if (authRevalidationRef.current === operation) authRevalidationRef.current = null; });
      authRevalidationRef.current = operation;
    };
    const offline = () => {
      const current = snapshotRef.current;
      if (!current.user) return;
      authRevision.current++;
      applyRestored({ state: "OFFLINE_SESSION", user: current.user });
    };
    const visible = () => { if (document.visibilityState === "visible") revalidate(); };
    window.addEventListener("offline", offline);
    window.addEventListener("online", revalidate);
    window.addEventListener("pageshow", revalidate);
    window.addEventListener("focus", revalidate);
    window.addEventListener(CLOUD_SYNC_REPAIR_REQUESTED_EVENT, revalidate);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", revalidate);
      window.removeEventListener("pageshow", revalidate);
      window.removeEventListener("focus", revalidate);
      window.removeEventListener(CLOUD_SYNC_REPAIR_REQUESTED_EVENT, revalidate);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [isolatedAuthCallback, client, restore, applyRestored]);

  useEffect(() => {
    if (isolatedAuthCallback) {
      setPendingLocalDataMigration(null); setDataReadyUserId(null); setLocalDataMigrationCollisions([]); setReviewedLocalDataImport(null); return;
    }
    if (!migrationUserId) {
      setPendingLocalDataMigration(null); setDataReadyUserId(null); setLocalDataMigrationCollisions([]); setReviewedLocalDataImport(null); return;
    }
    let active = true; const userId = migrationUserId;
    const controller = new AbortController();
    setLocalDataMigrationState("MIGRATION_COPYING");
    const approvedManifestId = approvedImport.current?.userId === userId ? approvedImport.current.manifestId : undefined;
    approvedImport.current = null;
    setDataReadyUserId(null);
    let deviceId: string;
    try {
      deviceId = getOrCreateDeviceIdentity(window.localStorage).deviceId;
    } catch {
      setImportNotice({ userId, message: t => t("inventoryFailed") });
      setLocalDataMigrationState({ state: "MIGRATION_FAILED", collection: "preferences", id: "GUEST_OR_LEGACY", reason: "COPY_FAILED" });
      setDataReadyUserId(userId);
      return;
    }
    // A stalled read-only inventory must never block local flight recovery.
    const inventoryTimer = approvedManifestId ? undefined : setTimeout(() => {
      if (!active) return;
      setDataReadyUserId(userId);
      setImportNotice({ userId, message: t => t("inventory") });
    }, 3_000);
    void migrateGuestAndLegacyToUser({ userId, deviceId, storage: window.localStorage, factory: window.indexedDB, signal: controller.signal, approvedManifestId })
      .then((report) => {
        if (!active || snapshotRef.current.user?.id !== userId) return;
        if (report.state === "OBSOLETE") return;
        setLocalDataImportState(report.state);
        if (report.state === "REVIEW_REQUIRED" || report.state === "DEFERRED" || report.state === "CLAIMED_OTHER") {
          const message: Notice = t => report.activeFlights ? t("active")
            : report.collisions.some(c => c.reason === "DUPLICATE_REGISTRATION") ? t("duplicate") : report.state === "REVIEW_REQUIRED" ? t("review", { count: report.entryCount ?? 0 })
            : report.state === "DEFERRED" ? t("deferred")
              : t("claimed");
          setImportNotice({ userId, message: report.retainedSources ?
            t => message(t) + " " + t("retained") : message });
          setLocalDataMigrationCollisions(report.collisions);
          setReviewedLocalDataImport((report.state === "REVIEW_REQUIRED" || report.state === "DEFERRED") && report.manifestId && report.collisions.length === 0 ? { userId, deviceId, manifestId: report.manifestId } : null);
          setLocalDataMigrationState("MIGRATION_IMPORT_SKIPPED");
          setDataReadyUserId(userId); window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT)); return;
        }
        if (report.state === "IMPORT_BLOCKED" || report.state === "SOURCE_CHANGED") {
          setReviewedLocalDataImport(null);
          setImportNotice({ userId, message: report.state === "SOURCE_CHANGED" ? t => t("changed") : t => t("blocked") });
          setLocalDataMigrationState({ state: "MIGRATION_FAILED", collection: "preferences", id: "GUEST_IMPORT_CLAIM", reason: "VERIFY_FAILED" });
          setDataReadyUserId(userId); return;
        }
        setImportNotice(report.retainedSources ? {
          userId, message: t => t("incompatible"),
        } : null);
        setReviewedLocalDataImport(null);
        setLocalDataMigrationCollisions(report.collisions); setLocalDataMigrationState("MIGRATION_COMPLETE");
        setDataReadyUserId(userId); window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT));
      })
      .catch(() => {
        if (!active) return;
        setImportNotice({ userId, message: t => t("interrupted") });
        setLocalDataMigrationState({ state: "MIGRATION_FAILED", collection: "preferences", id: "GUEST_OR_LEGACY", reason: "COPY_FAILED" });
        setDataReadyUserId(userId);
      })
      .finally(() => clearTimeout(inventoryTimer));
    return () => { active = false; clearTimeout(inventoryTimer); controller.abort(); };
  }, [isolatedAuthCallback, migrationUserId, localDataImportRetry, profileRevision]);

  const refreshHistoricalInventory = useCallback(() => {
    if (flightProtectedRef.current || snapshotRef.current.state !== "SIGNED_IN") return;
    approvedImport.current = null;
    setLocalDataImportRetry(value => value + 1);
  }, []);

  const decideReviewedLocalDataImport = useCallback((decision: LocalDataMigrationDecision): boolean => {
    const review = reviewedLocalDataImport;
    if (flightProtectedRef.current || snapshotRef.current.state !== "SIGNED_IN" || !review || snapshotRef.current.user?.id !== review.userId) return false;
    try {
      saveLocalDataMigrationDecision(window.localStorage, { ...review, decision });
      approvedImport.current = decision === "MIGRATION_APPROVED" ? review : null;
      setReviewedLocalDataImport(null);
      setLocalDataMigrationState("MIGRATION_COPYING");
      setLocalDataImportRetry(value => value + 1);
      return true;
    } catch { return false; }
  }, [reviewedLocalDataImport]);

  const decideLocalDataMigration = useCallback((decision: LocalDataMigrationDecision) => {
    const migration = pendingLocalDataMigration;
    if (snapshot.state !== "SIGNED_IN" || !migration || snapshot.user?.id !== migration.userId) return;
    saveLocalDataMigrationDecision(window.localStorage, {
      userId: migration.userId,
      deviceId: migration.deviceId,
      decision,
    });
    setPendingLocalDataMigration(null);
  }, [pendingLocalDataMigration, snapshot]);

  const resolvePilotQualificationsConflict = useCallback(async (conflictId: string, strategy: "DEVICE" | "CLOUD"): Promise<boolean> => {
    if (snapshot.state !== "SIGNED_IN" || !snapshot.user) return false;
    const userId = snapshot.user.id;
    try {
      const remaining = await resolvePilotQualificationsProfileConflict({
        userId, conflictId, strategy, storage: window.localStorage, factory: window.indexedDB,
        readCloudQualifications: () => readPilotQualificationsProfileFromCloud({ client: createBrowserSupabaseClient(), userId }),
        persistChoice: (conflict, selectedStrategy) => persistPilotQualificationsB6Choice({ scope: `USER:${userId}`, storage: window.localStorage, strategy: selectedStrategy, deviceProfile: conflict.deviceProfile, cloud: conflict.cloud, issues: new BrowserCloudSyncIssueRepository(window.localStorage, `USER:${userId}`) }),
      });
      if (snapshotRef.current.state !== "SIGNED_IN" || snapshotRef.current.user?.id !== userId) return false;
      setLocalDataMigrationCollisions(remaining);
      setLocalDataImportState(remaining.length ? "COMPLETE_WITH_COLLISIONS" : "COMPLETE");
      return true;
    } catch { return false; }
  }, [snapshot]);

  const assertProfileChangeAllowed = useCallback(() => {
    if (flightProtectedRef.current) throw new Error("FLIGHT_PROFILE_LOCKED");
  }, []);

  const signUp = useCallback(async (input: SignUpInput) => {
    assertProfileChangeAllowed();
    return (await provider.signUp(input)).id;
  }, [provider, assertProfileChangeAllowed]);

  const changeSession = useCallback(async (action: () => Promise<AuthSnapshot>, voluntaryLogout = false) => {
    assertProfileChangeAllowed();
    const revision = ++authRevision.current;
    explicitAction.current = revision;
    try {
      const next = await action();
      if (revision !== authRevision.current) return false;
      applyRestored(next, voluntaryLogout);
      return next.state === "SIGNED_IN";
    } finally {
      if (explicitAction.current === revision) explicitAction.current = null;
    }
  }, [applyRestored, assertProfileChangeAllowed]);

  const signIn = useCallback(async (input: AuthCredentials) => {
    await changeSession(async () => ({ state: "SIGNED_IN", user: await provider.signIn(input) }));
  }, [provider, changeSession]);

  const signOut = useCallback(async () => {
    await changeSession(async () => {
      await provider.signOut();
      return { state: "SIGNED_OUT", user: null };
    }, true);
  }, [provider, changeSession]);

  const confirmEmail = useCallback(async (code?: string) => {
    if (flightProtectedRef.current) return false;
    return changeSession(async () => {
      try {
        const user = await provider.confirmEmail(code);
        if (user) return { state: "SIGNED_IN", user };
      } catch {
        // Keep the existing confirmation failure path.
      }
      return { state: "SIGNED_OUT", user: null };
    });
  }, [provider, changeSession]);

  const requestPasswordReset = useCallback((email: string) => {
    assertProfileChangeAllowed();
    return provider.requestPasswordReset(email);
  }, [provider, assertProfileChangeAllowed]);
  const recoverPassword = useCallback((code: string, password: string) => {
    assertProfileChangeAllowed();
    return provider.recoverPassword(code, password);
  }, [provider, assertProfileChangeAllowed]);

  const runtimeKey = effectiveSnapshot.state === "SIGNED_IN" || effectiveSnapshot.state === "OFFLINE_SESSION" ? `USER:${effectiveSnapshot.user?.id}` : effectiveSnapshot.state;
  const userWaitingForMigration = !isolatedAuthCallback && (snapshot.state === "SIGNED_IN" || snapshot.state === "OFFLINE_SESSION") && snapshot.user && dataReadyUserId !== snapshot.user.id;
  const choicePending = effectiveSnapshot.state === "SIGNED_OUT";
  let runtimeChildren: React.ReactNode = null;
  if (authPath && (isolatedAuthCallback || choicePending || userWaitingForMigration)) {
    runtimeChildren = authChildren;
  } else if (effectiveSnapshot.state === "UNKNOWN") {
    runtimeChildren = <SessionStatus restoreFailed={restoreFailed} retry={() => {
      setRestoreFailed(false);
      setRestoreAttempt(value => value + 1);
    }} />;
  } else if (userWaitingForMigration) {
    runtimeChildren = <SessionStatus preparing />;
  } else if (choicePending) {
    runtimeChildren = <ProfileChoice />;
  } else {
    runtimeChildren = <Fragment key={runtimeKey}>{children}</Fragment>;
  }
  return <LanguageProvider userId={effectiveSnapshot.user?.id ?? null}>
    <LocalizedAuth value={{
      ...effectiveSnapshot, signUp, signIn, signOut, confirmEmail, requestPasswordReset, recoverPassword,
      pendingLocalDataMigration, localDataImportNotice, localDataImportState,
      localDataImportReviewPending: reviewedLocalDataImport !== null,
      decideReviewedLocalDataImport, decideLocalDataMigration, localDataMigrationState,
      localDataMigrationCollisions, resolvePilotQualificationsConflict, refreshHistoricalInventory,
      flightProtected, setFlightProtected, protectFlightStart,
    }}>
      {runtimeChildren}
    </LocalizedAuth>
  </LanguageProvider>;
}

function LocalizedAuth({ value, children }: {
  value: Omit<AuthContextValue, "localDataImportNotice"> & { localDataImportNotice: Notice | null };
  children: React.ReactNode;
}) {
  const { more } = useLanguage();
  return <AuthContext.Provider value={{ ...value, localDataImportNotice: value.localDataImportNotice?.(more) ?? null }}>
    {children}
  </AuthContext.Provider>;
}

function SessionStatus({ preparing, restoreFailed, retry }: { preparing?: boolean; restoreFailed?: boolean; retry?: () => void }) {
  const { auth: t } = useLanguage();
  if (!preparing) {
    return <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <p role="status">{restoreFailed ? t("failed") : t("checking")}</p>
      {restoreFailed && <button type="button" className="rounded-full border px-6 py-3" onClick={retry}>{t("retry")}</button>}
      <LanguageSelector />
    </main>;
  } else {
    return <main className="flex min-h-dvh items-center justify-center p-6 text-center">
      <p role="status">{t("preparing")}</p>
    </main>;
  }
}

export function useBalloonAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useBalloonAuth must be used inside BalloonAuthProvider");
  return context;
}
