"use client";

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
import { DATA_SCOPE_CHANGED_EVENT, setRuntimeAuthSnapshot, setRuntimeGuestModeActive } from "../lib/auth/dataScopeRuntime.ts";
import { isIsolatedAuthCallbackPath } from "../lib/auth/authCallbackPath.ts";
import { readPilotQualificationsProfileFromCloud } from "../lib/pilotQualificationsCloudReader.ts";
import { persistPilotQualificationsB6Choice } from "../lib/pilotQualificationsB6Persistence.ts";
import { BrowserCloudSyncIssueRepository } from "../lib/cloudSyncBrowser.ts";
import { CLOUD_SYNC_REPAIR_REQUESTED_EVENT } from "../lib/cloudSyncRepairEvent.ts";

type AuthContextValue = AuthSnapshot & Readonly<{
  signUp(input: SignUpInput): Promise<void>;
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
  authChoiceState: "AUTH_CHOICE_PENDING" | "GUEST_ACTIVE";
  activateGuestMode(): void;
}>;

const AuthContext = createContext<AuthContextValue | null>(null);

const guestPreviewSnapshot: AuthSnapshot = { state: "SIGNED_OUT", user: null };
const rejectPreviewAuth = async (): Promise<never> => {
  throw new Error("Authentification désactivée dans la Preview Terrain locale");
};

const guestPreviewAuth: AuthContextValue = {
  ...guestPreviewSnapshot,
  authChoiceState: "GUEST_ACTIVE",
  activateGuestMode: () => undefined,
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
  setRuntimeGuestModeActive(true);
  return <AuthContext.Provider value={guestPreviewAuth}>{children}</AuthContext.Provider>;
}

export function BalloonAuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  if (TERRAIN_LOCAL_PREVIEW) return <GuestPreviewAuthProvider>{children}</GuestPreviewAuthProvider>;
  // Call the normal provider as a component so preview never initializes Supabase.
  return <ConnectedAuthProvider>{children}</ConnectedAuthProvider>;
}

function ConnectedAuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const provider = useMemo(() => new SupabaseAuthProvider(createBrowserSupabaseClient()), []);
  const pathname = usePathname();
  const [snapshot, setSnapshot] = useState<AuthSnapshot>(UNKNOWN_AUTH_SNAPSHOT);
  const [localDataImportState, setLocalDataImportState] = useState<GuestToUserMigrationReport["state"] | null>(null);
  const [importNotice, setImportNotice] = useState<Readonly<{ userId: string; message: string }> | null>(null);
  const [pendingLocalDataMigration, setPendingLocalDataMigration] = useState<PendingLocalDataMigration | null>(null);
  const [localDataMigrationState, setLocalDataMigrationState] = useState<LocalDataMigrationState | null>(null);
  const [localDataMigrationCollisions, setLocalDataMigrationCollisions] = useState<readonly GuestToUserMigrationCollision[]>([]);
  const [reviewedLocalDataImport, setReviewedLocalDataImport] = useState<Readonly<{ userId: string; deviceId: string; manifestId: string }> | null>(null);
  const [localDataImportRetry, setLocalDataImportRetry] = useState(0);
  const [dataReadyUserId, setDataReadyUserId] = useState<string | null>(null);
  const [authChoiceState, setAuthChoiceState] = useState<"AUTH_CHOICE_PENDING" | "GUEST_ACTIVE">("AUTH_CHOICE_PENDING");
  const snapshotRef = useRef(snapshot);
  const authRevalidationRef = useRef<Promise<void> | null>(null);
  useEffect(() => { snapshotRef.current = snapshot; }, [snapshot]);
  const isolatedAuthCallback = isIsolatedAuthCallbackPath(pathname);
  const effectiveSnapshot = isolatedAuthCallback ? UNKNOWN_AUTH_SNAPSHOT : snapshot;
  const migrationUserId = snapshot.state === "SIGNED_IN" || snapshot.state === "OFFLINE_SESSION" ? snapshot.user?.id ?? null : null;
  const localDataImportNotice = !isolatedAuthCallback && importNotice?.userId === migrationUserId ? importNotice.message : null;
  setRuntimeAuthSnapshot(effectiveSnapshot);
  setRuntimeGuestModeActive(authChoiceState === "GUEST_ACTIVE");

  useEffect(() => { window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT)); }, [snapshot, authChoiceState]);

  useEffect(() => {
    if (isolatedAuthCallback) return;
    let active = true;
    void restoreAuthSnapshot({ provider, storage: window.localStorage, online: navigator.onLine })
      .then((restored) => { if (active) { setRuntimeAuthSnapshot(restored); setSnapshot(restored); } });
    return () => { active = false; };
  }, [isolatedAuthCallback, pathname, provider]);

  useEffect(() => {
    if (isolatedAuthCallback) return;
    const revalidate = () => {
      const current = snapshotRef.current;
      if (current.state !== "OFFLINE_SESSION" || !current.user || !navigator.onLine || authRevalidationRef.current) return;
      const expectedUserId = current.user.id;
      const operation = restoreAuthSnapshot({ provider, storage: window.localStorage, online: true })
        .then((restored) => {
          const latest = snapshotRef.current;
          if (latest.state !== "OFFLINE_SESSION" || latest.user?.id !== expectedUserId) return;
          setRuntimeAuthSnapshot(restored);
          setSnapshot(restored);
        })
        .finally(() => { if (authRevalidationRef.current === operation) authRevalidationRef.current = null; });
      authRevalidationRef.current = operation;
    };
    const visible = () => { if (document.visibilityState === "visible") revalidate(); };
    window.addEventListener("online", revalidate);
    window.addEventListener("pageshow", revalidate);
    window.addEventListener("focus", revalidate);
    window.addEventListener(CLOUD_SYNC_REPAIR_REQUESTED_EVENT, revalidate);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("online", revalidate);
      window.removeEventListener("pageshow", revalidate);
      window.removeEventListener("focus", revalidate);
      window.removeEventListener(CLOUD_SYNC_REPAIR_REQUESTED_EVENT, revalidate);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [isolatedAuthCallback, provider]);

  useEffect(() => {
    if (isolatedAuthCallback) {
      setPendingLocalDataMigration(null); setDataReadyUserId(null); setLocalDataMigrationCollisions([]); setReviewedLocalDataImport(null); return;
    }
    if (!migrationUserId) {
      setPendingLocalDataMigration(null); setDataReadyUserId(null); setLocalDataMigrationCollisions([]); setReviewedLocalDataImport(null); return;
    }
    let active = true; const userId = migrationUserId;
    const controller = new AbortController();
    setDataReadyUserId(null); setLocalDataMigrationState("MIGRATION_COPYING");
    const deviceId = getOrCreateDeviceIdentity(window.localStorage).deviceId;
    void migrateGuestAndLegacyToUser({ userId, deviceId, storage: window.localStorage, factory: window.indexedDB, signal: controller.signal })
      .then((report) => {
        if (!active) return;
        if (report.state === "OBSOLETE") return;
        setLocalDataImportState(report.state);
        if (report.state === "REVIEW_REQUIRED" || report.state === "DEFERRED" || report.state === "CLAIMED_OTHER") {
          const message = report.collisions.some(c => c.reason === "DUPLICATE_REGISTRATION") ? "Import de ballons suspendu : une immatriculation existe plusieurs fois. Les données invité sont conservées pour résolution. La synchronisation du compte reste disponible." : report.state === "REVIEW_REQUIRED" ? "Import local suspendu : propriété ou consentement des anciennes données à vérifier. Ces données ne sont pas importées ni couvertes par la synchronisation du compte."
            : report.state === "DEFERRED" ? "Import des données locales reporté. La synchronisation des données du compte reste disponible."
              : "Les données invité déjà revendiquées par un autre compte ne sont pas importées.";
          setImportNotice({ userId, message });
          setLocalDataMigrationCollisions(report.collisions);
          setReviewedLocalDataImport(report.state === "REVIEW_REQUIRED" && report.manifestId && report.collisions.length === 0 ? { userId, deviceId, manifestId: report.manifestId } : null);
          setLocalDataMigrationState("MIGRATION_IMPORT_SKIPPED");
          setDataReadyUserId(userId); window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT)); return;
        }
        if (report.state === "IMPORT_BLOCKED" || report.state === "SOURCE_CHANGED") {
          setReviewedLocalDataImport(null);
          setImportNotice({ userId, message: report.state === "SOURCE_CHANGED" ? "Import local suspendu : les sources ont changé. Une nouvelle tentative est nécessaire." : "Import local suspendu : sources ou stockage indisponibles ou invalides." });
          setLocalDataMigrationState({ state: "MIGRATION_FAILED", collection: "preferences", id: "GUEST_IMPORT_CLAIM", reason: "VERIFY_FAILED" });
          setDataReadyUserId(userId); return;
        }
        setImportNotice(null);
        setReviewedLocalDataImport(null);
        setLocalDataMigrationCollisions(report.collisions); setLocalDataMigrationState("MIGRATION_COMPLETE");
        setDataReadyUserId(userId); window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT));
      })
      .catch(() => {
        if (!active) return;
        setLocalDataMigrationState({ state: "MIGRATION_FAILED", collection: "preferences", id: "GUEST_OR_LEGACY", reason: "COPY_FAILED" });
        setDataReadyUserId(userId);
      });
    return () => { active = false; controller.abort(); };
  }, [isolatedAuthCallback, migrationUserId, localDataImportRetry]);

  const decideReviewedLocalDataImport = useCallback((decision: LocalDataMigrationDecision): boolean => {
    const review = reviewedLocalDataImport;
    if ((snapshot.state !== "SIGNED_IN" && snapshot.state !== "OFFLINE_SESSION") || !review || snapshot.user?.id !== review.userId) return false;
    try {
      saveLocalDataMigrationDecision(window.localStorage, { ...review, decision });
      setReviewedLocalDataImport(null);
      setLocalDataMigrationState("MIGRATION_COPYING");
      setLocalDataImportRetry(value => value + 1);
      return true;
    } catch { return false; }
  }, [reviewedLocalDataImport, snapshot]);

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
    if ((snapshot.state !== "SIGNED_IN" && snapshot.state !== "OFFLINE_SESSION") || !snapshot.user) return false;
    const userId = snapshot.user.id;
    try {
      const remaining = await resolvePilotQualificationsProfileConflict({
        userId, conflictId, strategy, storage: window.localStorage, factory: window.indexedDB,
        readCloudQualifications: () => readPilotQualificationsProfileFromCloud({ client: createBrowserSupabaseClient(), userId }),
        persistChoice: (conflict, selectedStrategy) => persistPilotQualificationsB6Choice({ scope: `USER:${userId}`, storage: window.localStorage, strategy: selectedStrategy, deviceProfile: conflict.deviceProfile, cloud: conflict.cloud, issues: new BrowserCloudSyncIssueRepository(window.localStorage, `USER:${userId}`) }),
      });
      if (snapshot.user.id !== userId) return false;
      setLocalDataMigrationCollisions(remaining);
      setLocalDataImportState(remaining.length ? "COMPLETE_WITH_COLLISIONS" : "COMPLETE");
      return true;
    } catch { return false; }
  }, [snapshot]);

  const signUp = useCallback(async (input: SignUpInput) => {
    await provider.signUp(input);
  }, [provider]);

  const signIn = useCallback(async (input: AuthCredentials) => {
    const user = await provider.signIn(input);
    saveLocalAuthSession(window.localStorage, user);
    setAuthChoiceState("AUTH_CHOICE_PENDING");
    setRuntimeAuthSnapshot({ state: "SIGNED_IN", user });
    setSnapshot({ state: "SIGNED_IN", user });
  }, [provider]);

  const signOut = useCallback(async () => {
    await provider.signOut();
    clearLocalAuthSession(window.localStorage);
    setAuthChoiceState("AUTH_CHOICE_PENDING");
    setRuntimeAuthSnapshot({ state: "SIGNED_OUT", user: null });
    setSnapshot({ state: "SIGNED_OUT", user: null });
  }, [provider]);

  const activateGuestMode = useCallback(() => {
    if (snapshot.state !== "SIGNED_OUT") return;
    setAuthChoiceState("GUEST_ACTIVE");
    setRuntimeGuestModeActive(true);
    window.dispatchEvent(new Event(DATA_SCOPE_CHANGED_EVENT));
  }, [snapshot.state]);

  const confirmEmail = useCallback(async (code?: string) => {
    try {
      const user = await provider.confirmEmail(code);
      if (!user) {
        setRuntimeAuthSnapshot({ state: "SIGNED_OUT", user: null });
        setSnapshot({ state: "SIGNED_OUT", user: null });
        return false;
      }
      saveLocalAuthSession(window.localStorage, user);
      setRuntimeAuthSnapshot({ state: "SIGNED_IN", user });
      setSnapshot({ state: "SIGNED_IN", user });
      return true;
    } catch {
      setRuntimeAuthSnapshot({ state: "SIGNED_OUT", user: null });
      setSnapshot({ state: "SIGNED_OUT", user: null });
      return false;
    }
  }, [provider]);

  const requestPasswordReset = useCallback((email: string) => provider.requestPasswordReset(email), [provider]);
  const recoverPassword = useCallback((code: string, password: string) => provider.recoverPassword(code, password), [provider]);

  const runtimeKey = effectiveSnapshot.state === "SIGNED_IN" || effectiveSnapshot.state === "OFFLINE_SESSION" ? `USER:${effectiveSnapshot.user?.id}` : `${effectiveSnapshot.state}:${authChoiceState}`;
  const userWaitingForMigration = !isolatedAuthCallback && (snapshot.state === "SIGNED_IN" || snapshot.state === "OFFLINE_SESSION") && snapshot.user && dataReadyUserId !== snapshot.user.id;
  const runtimeChildren = (effectiveSnapshot.state === "UNKNOWN" && !isolatedAuthCallback) || userWaitingForMigration ? null : <Fragment key={runtimeKey}>{children}</Fragment>;
  return <AuthContext.Provider value={{ ...effectiveSnapshot, signUp, signIn, signOut, confirmEmail, requestPasswordReset, recoverPassword, pendingLocalDataMigration, localDataImportNotice, localDataImportState, localDataImportReviewPending: reviewedLocalDataImport !== null, decideReviewedLocalDataImport, decideLocalDataMigration, localDataMigrationState, localDataMigrationCollisions, resolvePilotQualificationsConflict, authChoiceState, activateGuestMode }}>{runtimeChildren}</AuthContext.Provider>;
}

export function useBalloonAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useBalloonAuth must be used inside BalloonAuthProvider");
  return context;
}
