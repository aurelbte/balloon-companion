"use client";

import { useClock } from "../../hooks/useClock";
import { useLanguage } from "../../contexts/LanguageContext";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import LegacyFlightRecovery from "../../components/auth/LegacyFlightRecovery";
import { useBalloonAuth } from "../../contexts/AuthContext.tsx";
import { inspectCloudSyncRuntimeControllerState, retryCloudSyncThroughRuntimeController, synchronizeCloudNowThroughRuntimeController } from "../../components/cloud/CloudSyncRuntime.tsx";
import { getRuntimeDataScope } from "../../lib/auth/dataScopeRuntime.ts";
import { useCloudSyncVerdict } from "../../lib/useCloudSyncVerdict.ts";
import { CLOUD_SYNC_VERDICT_CHANGED_EVENT, CLOUD_SYNC_VERDICT_LABELS } from "../../lib/cloudSyncVerdict.ts";
import { CLOUD_SYNC_ISSUES_CHANGED_EVENT } from "../../lib/cloudSyncBrowser.ts";
import { createBrowserCrudConflictResolver } from "../../lib/crudConflictBrowser.ts";
import { createBrowserSupabaseClient } from "../../lib/supabase/client.ts";
import { loadFavoriteLaunchSites } from "../../lib/favoriteLaunchSites.ts";
import { loadFavoriteWeatherPlaces } from "../../lib/favoriteWeatherPlaces.ts";
import { loadBalloonRegistry } from "../../lib/balloonStorage.ts";
import type { AggregatedCloudSyncConflict } from "../../lib/crudConflictResolution.ts";
import { listPilotQualificationsProfileConflicts, type PilotQualificationsProfileConflict } from "../../lib/auth/guestToUserMigration.ts";
import type { QualificationProfile } from "../../lib/pilotQualifications.ts";
import { readPilotQualificationsProfileFromCloud } from "../../lib/pilotQualificationsCloudReader.ts";

const DOMAIN_LABEL: Record<string, string> = {
  "favorite-weather-place": "Lieu météo favori", "favorite-launch-site": "Terrain favori",
  balloon: "Ballon", flight: "Vol", "logbook-entry": "Ascension officielle", "balloon-document": "Document ballon", "pilot-qualifications": "Qualifications pilote",
};
const PROTECTED_PREFERENCE_LABEL: Record<string, string> = {
  "weather-preferences": "Préférences météo", "unit-preferences": "Préférences d’unités", "aviation-preferences": "Préférences aviation",
};
function shortId(value: string | null): string { return !value ? "inconnu" : value.length <= 12 ? value : `${value.slice(0, 6)}…${value.slice(-4)}`; }

function yesNo(value: boolean): string { return value ? "Oui" : "Non"; }
function list(value: readonly string[]): string { return value.length ? value.join(", ") : "Non renseigné"; }
function initialSituation(profile: QualificationProfile, translate: (value: string) => string): string {
  const value = profile.declaredBplInitialSituation;
  return `${value.referenceDateIso ?? translate("Date non renseignée")} · ${translate("expérience")} ${translate(value.recentExperienceSatisfied === null ? "non renseignée" : yesNo(value.recentExperienceSatisfied))}`;
}
function commercialSituations(profile: QualificationProfile, translate: (value: string) => string): string {
  if (!profile.declaredCommercialInitialSituations.length) return translate("Aucune");
  return profile.declaredCommercialInitialSituations.map(value => `${value.balloonClass.classId}${value.balloonClass.groupId ? ` ${value.balloonClass.groupId}` : ""} · ${value.referenceDateIso ?? translate("date non renseignée")} · ${translate("récence")} ${translate(value.recencySatisfied === null ? "non renseignée" : yesNo(value.recencySatisfied))}`).join(" ; ");
}
function QualificationProfileSummary({ profile }: Readonly<{ profile: QualificationProfile }>) {
  const { phase: t, label: translate } = useLanguage();
  const rows = [
    [t("profileReady"), yesNo(profile.configured)], [t("licence"), profile.licenceType ?? "Non renseignée"],
    [t("bplClasses"), list(profile.bplBalloonClasses)], [t("hotGroup"), profile.hotAirBalloonGroupPrivilege ?? "Non renseigné"],
    [t("commercialOps"), yesNo(profile.commercialOperationsEnabled)], [t("commercialClasses"), list(profile.commercialBalloonClasses)],
    [t("groupCommercial"), profile.commercialHotAirBalloonGroupPrivilege ?? "Non renseigné"], ["FI(B)", yesNo(profile.fiBEnabled)],
    ["FE(B)", yesNo(profile.feBEnabled)], [t("historySince"), profile.historyCoverageStartDate ?? "Non renseigné"],
    [t("initialBpl"), initialSituation(profile, translate)], [t("commercialSituations"), commercialSituations(profile, translate)],
  ] as const;
  return <dl className="mt-2 space-y-1 text-sm">{rows.map(([term, value]) => <div key={translate(term)} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-2"><dt className="text-slate-600">{translate(term)}</dt><dd className="break-words font-medium text-slate-950">{translate(value)}</dd></div>)}</dl>;
}

export default function CloudSyncPage() {
  const { phase: t, label: translate, locale, more } = useLanguage();
  const { clock } = useClock();
  const auth = useBalloonAuth();
  const [issues, setIssues] = useState<readonly AggregatedCloudSyncConflict[]>([]);
  const [issuesReadError, setIssuesReadError] = useState(false);
  const [resolving, setResolving] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [importDecisionBusy, setImportDecisionBusy] = useState(false);
  const [qualificationConflicts, setQualificationConflicts] = useState<readonly PilotQualificationsProfileConflict[]>([]);
  const [qualificationDetailsScope, setQualificationDetailsScope] = useState<string | null>(null);
  const [qualificationChoice, setQualificationChoice] = useState<Readonly<{ conflictId: string; strategy: "DEVICE" | "CLOUD" }> | null>(null);
  const [qualificationCloudState, setQualificationCloudState] = useState<"IDLE" | "LOADING" | "AVAILABLE" | "UNAVAILABLE">("IDLE");
  const [preferenceChoice, setPreferenceChoice] = useState<Readonly<{ entityType: string; strategy: "LOCAL" | "CLOUD" }> | null>(null);
  const [orphanedChoice, setOrphanedChoice] = useState<Readonly<{ entityType: "flight" | "logbook-entry"; entityId: string; mutationIds: readonly string[]; execute: () => Promise<unknown>; cleanupDiagnostic?: () => Promise<unknown> }> | null>(null);
  const scope = auth.state === "SIGNED_IN" && auth.user?.id ? `USER:${auth.user.id}` as const : null;
  const verdict = useCloudSyncVerdict(scope);
  const resolver = useMemo(() => scope && typeof window !== "undefined" ? createBrowserCrudConflictResolver({ client: createBrowserSupabaseClient(), storage: window.localStorage, scope }) : null, [scope]);

  const refreshSequence = useRef(0);
  const orphanRecoveryScope = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const next = resolver ? await resolver.listConflicts() : [];
      if (sequence === refreshSequence.current && getRuntimeDataScope() === scope) { setIssues(next); setIssuesReadError(false); }
    } catch { if (sequence === refreshSequence.current && getRuntimeDataScope() === scope) setIssuesReadError(true); }
  }, [resolver, scope]);
  useEffect(() => {
    queueMicrotask(() => void refresh());
    window.addEventListener(CLOUD_SYNC_ISSUES_CHANGED_EVENT, refresh);
    window.addEventListener(CLOUD_SYNC_VERDICT_CHANGED_EVENT, refresh);
    window.addEventListener("online", refresh); window.addEventListener("offline", refresh);
    return () => { refreshSequence.current += 1; window.removeEventListener(CLOUD_SYNC_ISSUES_CHANGED_EVENT, refresh); window.removeEventListener(CLOUD_SYNC_VERDICT_CHANGED_EVENT, refresh); window.removeEventListener("online", refresh); window.removeEventListener("offline", refresh); };
  }, [refresh]);
  useEffect(() => {
    if (!resolver || !scope || orphanRecoveryScope.current === scope) return;
    orphanRecoveryScope.current = scope;
    void (async () => [await resolver.recoverHistoricalOrphanedFlightDiagnostics(), await resolver.recoverHistoricalOrphanedLogbookEntryDiagnostics()])().then(async (recoveries) => {
      if (!recoveries.some(({ removedEntityIds }) => removedEntityIds.length) || getRuntimeDataScope() !== scope) return;
      await refresh();
      if (inspectCloudSyncRuntimeControllerState().scope === scope) {
        await synchronizeCloudNowThroughRuntimeController().catch(() => undefined);
      }
      if (getRuntimeDataScope() === scope) await refresh();
    }).catch(() => undefined);
  }, [refresh, resolver, scope]);

  const qualificationCollisionKey = auth.localDataMigrationCollisions.filter(collision => collision.domain === "pilot-qualifications-profile" && collision.entityId === "singleton").map(collision => collision.source).sort().join(":");
  useEffect(() => {
    let active = true;
    if (!scope || !qualificationCollisionKey) { queueMicrotask(() => { if (active) { setQualificationConflicts([]); setQualificationDetailsScope(null); setQualificationCloudState("IDLE"); } }); return () => { active = false; }; }
    queueMicrotask(() => { if (active) { setQualificationConflicts([]); setQualificationDetailsScope(null); setQualificationCloudState("LOADING"); } });
    const userId = scope.slice(5), client = createBrowserSupabaseClient();
    void listPilotQualificationsProfileConflicts({
      userId, storage: window.localStorage, factory: window.indexedDB,
      readCloudQualifications: () => readPilotQualificationsProfileFromCloud({ client, userId }),
    })
      .then(conflicts => { if (active && getRuntimeDataScope() === scope) { setQualificationConflicts(conflicts); setQualificationDetailsScope(scope); setQualificationCloudState("AVAILABLE"); } })
      .catch(() => { if (active) setQualificationCloudState("UNAVAILABLE"); });
    return () => { active = false; };
  }, [qualificationCollisionKey, scope]);

  const label = (issue: AggregatedCloudSyncConflict) => {
    let name: string | undefined;
    if (issue.entityType === "favorite-launch-site") name = loadFavoriteLaunchSites().find(({ id }) => id === issue.entityId)?.name;
    if (issue.entityType === "favorite-weather-place") name = loadFavoriteWeatherPlaces().find(({ id }) => id === issue.entityId)?.name;
    if (issue.entityType === "balloon") name = loadBalloonRegistry().balloons.find(({ id }) => id === issue.entityId)?.registration;
    return `${translate(DOMAIN_LABEL[issue.entityType] ?? "Donnée")}${name ? ` — ${name}` : ""}`;
  };
  const resolve = async (issue: AggregatedCloudSyncConflict, strategy: "LOCAL" | "SERVER" | "BUSINESS" | "FLIGHT_PAYLOAD") => {
    if (!resolver) return;
    setResolving(`${issue.entityType}:${issue.entityId}`); setActionError(null);
    try {
      if (strategy === "BUSINESS") await resolver.retryDuplicateRegistration(issue.entityId);
      else if (strategy === "FLIGHT_PAYLOAD") await resolver.reconcileBlockedFlight(issue.entityId);
      else if (strategy === "LOCAL") await resolver.resolveLocalWins(issue.entityType, issue.entityId);
      else await resolver.resolveServerWins(issue.entityType, issue.entityId);
      await refresh();
      if (issue.entityType === "pilot-qualifications" && inspectCloudSyncRuntimeControllerState().scope === scope) await synchronizeCloudNowThroughRuntimeController();
    } catch (error) { setActionError(strategy === "FLIGHT_PAYLOAD" && error instanceof Error ? error.message : t("resolveError")); }
    finally { setResolving(null); }
  };
  const decideLocalImport = (decision: "MIGRATION_APPROVED" | "MIGRATION_DEFERRED") => {
    setImportDecisionBusy(true); setActionError(null);
    if (!auth.decideReviewedLocalDataImport(decision)) {
      setImportDecisionBusy(false);
      setActionError("La décision n’a pas pu être enregistrée sur cet appareil.");
    }
    setImportDecisionBusy(false);
  };
  const confirmQualificationChoice = async () => {
    if (!qualificationChoice) return;
    setResolving(qualificationChoice.conflictId); setActionError(null);
    const resolved = await auth.resolvePilotQualificationsConflict(qualificationChoice.conflictId, qualificationChoice.strategy);
    if (resolved) {
      setQualificationConflicts(current => current.filter(conflict => conflict.id !== qualificationChoice.conflictId));
      setQualificationChoice(null);
    } else setActionError("Le conflit de qualifications n’a pas été résolu. Aucune donnée n’a été écartée.");
    setResolving(null);
  };

  const hasQualificationCollision = Boolean(qualificationCollisionKey);
  const visibleQualificationConflicts = qualificationDetailsScope === scope ? qualificationConflicts : [];
  const otherLocalCollisions = auth.localDataMigrationCollisions.filter(collision => collision.domain !== "pilot-qualifications-profile" || collision.entityId !== "singleton");
  const protectedPreferenceChains = Object.keys(PROTECTED_PREFERENCE_LABEL).flatMap(entityType => {
    const members = issues.filter(issue => issue.entityType === entityType && issue.entityId === "singleton" && issue.lastErrorCode === "CONFLICT");
    return members.length ? [{ entityType, members }] : [];
  });
  const ordinaryIssues = issues.filter(issue => !protectedPreferenceChains.some(chain => chain.entityType === issue.entityType && issue.entityId === "singleton"));
  const resolveProtectedPreference = async () => {
    if (!resolver || !preferenceChoice) return;
    const key = `${preferenceChoice.entityType}:singleton`;
    setResolving(key); setActionError(null);
    try {
      if (preferenceChoice.strategy === "LOCAL") await resolver.resolveProtectedLocalWins(preferenceChoice.entityType);
      else await resolver.resolveProtectedCloudWins(preferenceChoice.entityType);
      setPreferenceChoice(null);
      await refresh();
      if (inspectCloudSyncRuntimeControllerState().scope === scope) await synchronizeCloudNowThroughRuntimeController();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("resolutionRetry"));
    } finally { setResolving(null); }
  };
  const prepareOrphanedFlightAbandonment = async (entityId: string) => {
    if (!resolver) return;
    setResolving(`flight:${entityId}`); setActionError(null);
    try {
      const prepared = await resolver.prepareOrphanedFlightAbandonment(entityId);
      if (!prepared.mutationIds.length) throw new Error("La demande bloquée n’est plus présente.");
      setOrphanedChoice({ ...prepared, entityType: "flight" });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("localCheckFailed"));
    } finally { setResolving(null); }
  };
  const prepareOrphanedLogbookEntryAbandonment = async (entityId: string) => {
    if (!resolver) return;
    setResolving(`logbook-entry:${entityId}`); setActionError(null);
    try {
      const prepared = await resolver.prepareOrphanedLogbookEntryAbandonment(entityId);
      if (!prepared.mutationIds.length) throw new Error("La demande bloquée n’est plus présente.");
      setOrphanedChoice({ ...prepared, entityType: "logbook-entry" });
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("localCheckFailed"));
    } finally { setResolving(null); }
  };
  const confirmOrphanedAbandonment = async () => {
    if (!orphanedChoice) return;
    const key = `${orphanedChoice.entityType}:${orphanedChoice.entityId}`;
    setResolving(key); setActionError(null);
    try {
      await orphanedChoice.execute();
      setOrphanedChoice(null);
      await refresh();
      if (inspectCloudSyncRuntimeControllerState().scope === scope) await synchronizeCloudNowThroughRuntimeController().catch(() => undefined);
      if (orphanedChoice.entityType === "logbook-entry" && getRuntimeDataScope() === scope) {
        await orphanedChoice.cleanupDiagnostic?.();
        if (inspectCloudSyncRuntimeControllerState().scope === scope) await synchronizeCloudNowThroughRuntimeController().catch(() => undefined);
      }
      if (getRuntimeDataScope() === scope) await refresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("abandonFailed"));
    } finally { setResolving(null); }
  };

  return <main className="mx-auto min-h-screen max-w-2xl px-5 py-8 pb-24">
    <Link href="/more" className="text-sm text-slate-600">{t("returnMore")}</Link>
    <h1 className="mt-5 text-2xl font-semibold">{t("cloudSync")}</h1>
    {auth.localDataImportNotice && !auth.flightProtected && <LegacyFlightRecovery onFinished={auth.refreshHistoricalInventory} />}
    {auth.localDataImportNotice && <section className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-slate-950" role="status"><h2 className="font-semibold">{t("localData")}</h2><p className="mt-1 text-sm text-amber-950">{translate(auth.localDataImportNotice)}</p>{auth.localDataImportReviewPending && auth.state === "SIGNED_IN" && !auth.flightProtected && <><p className="mt-3 text-sm text-amber-950">{t("localConsent")} {auth.user?.email}.</p><div className="mt-3 flex flex-wrap gap-2"><button className="rounded-xl bg-slate-900 px-4 py-2 text-white disabled:opacity-50" type="button" disabled={importDecisionBusy} onClick={() => decideLocalImport("MIGRATION_APPROVED")}>{t("attachData")}</button><button className="rounded-xl border border-amber-600 bg-white px-4 py-2 text-slate-950 disabled:opacity-50" type="button" disabled={importDecisionBusy} onClick={() => decideLocalImport("MIGRATION_DEFERRED")}>{t("delay")}</button></div></>}</section>}
    {auth.localDataImportNotice && !auth.localDataImportReviewPending && auth.state === "SIGNED_IN" && !auth.flightProtected &&
      <button className="mt-3 rounded-xl border px-4 py-2" type="button" onClick={auth.refreshHistoricalInventory}>{t("recheck")}</button>}
    {visibleQualificationConflicts.map(conflict => <section key={conflict.id} className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-slate-950" role="alert">
      <h2 className="font-semibold">{t("different")}</h2>
      <p className="mt-1 text-sm text-slate-700">{t("chooseVersion")}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <article className="rounded-xl border border-slate-200 bg-white p-3"><h3 className="font-semibold">{t("thisDevice")}</h3><QualificationProfileSummary profile={conflict.deviceProfile} /></article>
        <article className="rounded-xl border border-slate-200 bg-white p-3"><h3 className="font-semibold">{t("inCloud")}</h3><QualificationProfileSummary profile={conflict.cloudProfile} /></article>
      </div>
      {!qualificationChoice || qualificationChoice.conflictId !== conflict.id ? <div className="mt-4 flex flex-wrap gap-2">
        <button className="rounded-xl bg-slate-900 px-4 py-2 text-white disabled:opacity-50" type="button" disabled={resolving !== null} onClick={() => setQualificationChoice({ conflictId: conflict.id, strategy: "DEVICE" })}>{t("keepDevice")}</button>
        <button className="rounded-xl border border-slate-400 bg-white px-4 py-2 disabled:opacity-50" type="button" disabled={resolving !== null} onClick={() => setQualificationChoice({ conflictId: conflict.id, strategy: "CLOUD" })}>{t("keepCloud")}</button>
      </div> : <div className="mt-4 rounded-xl border border-amber-400 bg-white p-3">
        <p className="text-sm font-medium">{t("confirmChoice")} {qualificationChoice.strategy === "DEVICE" ? t("replaceCloud") : t("discardLocal")}</p>
        <div className="mt-3 flex gap-2"><button className="rounded-xl bg-slate-900 px-4 py-2 text-white disabled:opacity-50" type="button" disabled={resolving !== null} onClick={() => void confirmQualificationChoice()}>{t("confirm")}</button><button className="rounded-xl border border-slate-400 bg-white px-4 py-2 disabled:opacity-50" type="button" disabled={resolving !== null} onClick={() => setQualificationChoice(null)}>{t("cancel")}</button></div>
      </div>}
    </section>)}
    {hasQualificationCollision && qualificationCloudState !== "AVAILABLE" && <section className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-slate-950" role="status"><h2 className="font-semibold">{t("different")}</h2><p className="mt-1 text-sm text-slate-700">{qualificationCloudState === "LOADING" ? t("readingCloud") : t("compareCloud")}</p></section>}
    {otherLocalCollisions.length > 0 && <section className="mt-5 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-950" role="alert"><h2 className="font-semibold">{t("localConflicts")}</h2><p className="mt-1 text-sm text-red-900">{t("localUnlinked")}</p><ul className="mt-3 list-disc pl-5 text-sm text-red-900">{otherLocalCollisions.map((collision, index) => <li key={`${collision.domain}:${collision.entityId}:${index}`}>{collision.reason === "DUPLICATE_REGISTRATION" ? t("duplicateBalloon", { id: collision.entityId }) : `${collision.domain} — ${collision.entityId}`}</li>)}</ul>{otherLocalCollisions.some(collision => collision.reason === "DUPLICATE_REGISTRATION") && <Link className="mt-3 inline-block underline" href="/more/profile/balloons">{t("viewMyBalloons")}</Link>}</section>}
    <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 text-slate-950">
      <h2 className="font-semibold">{verdict.checking ? t("checking") : more(verdict.state)}</h2>
      <p className="mt-1 text-sm text-slate-600">{verdict.checking && verdict.reason !== "Vérification en cours…" ? t("lastKnown", { reason: translate(verdict.reason) }) : translate(verdict.reason)}</p>
      {verdict.verifiedAt && <p>{more("verified", { date: clock(new Date(verdict.verifiedAt).toLocaleString(locale, { hourCycle: "h23" })) })}</p>}
      {verdict.bootstrapAt && <p>{more("bootstrap", { date: clock(new Date(verdict.bootstrapAt).toLocaleString(locale, { hourCycle: "h23" })) })}</p>}
      <p className="mt-2 text-sm">{t("syncScope")}</p>
      <p className="mt-2 text-sm">{t("localFiles")}</p>
      <p className="mt-1 text-sm">{t("excluded")}</p>
      {(["ERROR", "PENDING", "UNVERIFIABLE"].includes(verdict.state) || actionError) && <><p className="mt-2 text-sm text-red-700">{actionError ? translate(actionError) : t("checkStatus")}</p><button className="mt-3 rounded-xl border px-4 py-2" type="button" onClick={retryCloudSyncThroughRuntimeController}>{t("retry")}</button></>}
      {verdict.state === "CONFLICT" && <p className="mt-2 text-sm text-amber-800">{t("resolveFirst")}</p>}
    </section>
    {issuesReadError && <section className="mt-5 rounded-2xl border border-red-300 bg-red-50 p-5 text-red-950" role="alert"><h2 className="font-semibold">{t("conflictRead")}</h2><p className="mt-1 text-sm">{t("conflictRetain")}</p><button className="mt-3 rounded-xl border border-red-400 bg-white px-4 py-2" type="button" onClick={() => void refresh()}>{t("reloadConflicts")}</button></section>}
    {issues.length > 0 && <section className="mt-5 space-y-3" aria-label={t("cloudConflicts")}>
      <p className="text-sm text-slate-700">{t("attentionConflicts")}</p>
      {protectedPreferenceChains.map(chain => { const key = `${chain.entityType}:singleton`; const choice = preferenceChoice?.entityType === chain.entityType ? preferenceChoice : null; return <article key={key} className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-slate-950">
        <h2 className="font-semibold">{translate(PROTECTED_PREFERENCE_LABEL[chain.entityType])} {t("syncConflict")}</h2>
        <p className="mt-1 text-sm text-slate-900">{t(chain.members.length > 1 ? "oldOther" : "oldOne", { count: chain.members.length })}</p>
        <p className="mt-2 text-sm text-slate-800">{t("prefsExplain")}</p>
        {resolving === key ? <p className="mt-3 font-medium">{t("resolving")}</p> : choice ? <div className="mt-3 rounded-xl border border-amber-400 bg-white p-3">
          <p className="text-sm font-medium text-slate-950">{t(choice.strategy === "LOCAL" ? "confirmPrefsLocal" : "confirmPrefsCloud")}</p>
          <div className="mt-3 flex gap-2"><button className="rounded-xl bg-slate-900 px-4 py-2 text-white" onClick={() => void resolveProtectedPreference()}>{t("confirm")}</button><button className="rounded-xl border border-slate-500 bg-white px-4 py-2 font-medium text-slate-950" onClick={() => setPreferenceChoice(null)}>{t("cancel")}</button></div>
        </div> : <div className="mt-4 flex flex-wrap gap-2">
          <button className="rounded-xl bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={resolving !== null} onClick={() => setPreferenceChoice({ entityType: chain.entityType, strategy: "LOCAL" })}>{t("keepPrefs")}</button>
          <button className="rounded-xl border border-slate-400 bg-white px-4 py-2 disabled:opacity-50" disabled={resolving !== null} onClick={() => setPreferenceChoice({ entityType: chain.entityType, strategy: "CLOUD" })}>{t("keepPrefsCloud")}</button>
        </div>}
      </article>; })}
      {ordinaryIssues.map((issue, index) => { const key = `${issue.entityType}:${issue.entityId}:${issue.mutationId ?? "diagnostic"}:${index}`; return <article key={key} className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-slate-950">
        <h2 className="font-semibold">{label(issue)}</h2>
        <p className="mt-1 break-words text-xs text-slate-600">{issue.entityType} {t("entity")} {shortId(issue.entityId)} {t("mutation")} {translate(shortId(issue.mutationId))}</p>
        <p className="mt-1 text-xs text-slate-600">{issue.operation ?? t("unknownOp")} · {issue.createdAt ? clock(new Date(issue.createdAt).toLocaleString(locale, { hourCycle: "h23" })) : t("dateUnknown")} {t("baseRevision")} {issue.baseRevision ?? "inconnue"}</p>
        {issue.integrity === "MUTATION_WITHOUT_DIAGNOSTIC" && <p className="mt-2 text-sm font-medium text-amber-900">{t("conflictIncomplete")}</p>}
        {issue.integrity === "DIAGNOSTIC_WITHOUT_MUTATION" && <p className="mt-2 text-sm font-medium text-amber-900">{t("conflictDiagnostic")}</p>}
        {issue.resolution === "FLIGHT_PAYLOAD" ? <>
          <p className="mt-2 text-sm">{t("badPayload")}</p>
          <button className="mt-3 rounded-xl bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={resolving !== null} onClick={() => void resolve(issue, "FLIGHT_PAYLOAD")}>{t("rebuild")}</button>
        </> : issue.resolution === "FLIGHT_ORPHAN" ? <>
          <p className="mt-2 font-medium">{t("missingLocal")}</p>
          <p className="mt-1 text-sm">{t("rebuildFailed")}</p>
          {orphanedChoice?.entityType === "flight" && orphanedChoice.entityId === issue.entityId ? <div className="mt-3 rounded-xl border border-amber-400 bg-white p-3">
            <p className="break-words text-sm font-medium">{t(orphanedChoice.mutationIds.length > 1 ? "abandonOther" : "abandonOne", { count: orphanedChoice.mutationIds.length, id: issue.entityId })}</p>
            <p className="mt-1 text-sm text-slate-700">{t("noFlightChange")}</p>
            <div className="mt-3 flex gap-2"><button className="rounded-xl bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={resolving !== null} onClick={() => void confirmOrphanedAbandonment()}>{t("confirmAbandon")}</button><button className="rounded-xl border border-slate-500 bg-white px-4 py-2 font-medium text-slate-950 disabled:opacity-50" disabled={resolving !== null} onClick={() => setOrphanedChoice(null)}>{t("cancel")}</button></div>
          </div> : <button className="mt-3 rounded-xl border border-amber-700 bg-white px-4 py-2 font-medium text-amber-950 disabled:opacity-50" disabled={resolving !== null} onClick={() => void prepareOrphanedFlightAbandonment(issue.entityId)}>{t("abandonSync")}</button>}
        </> : issue.resolution === "LOGBOOK_ORPHAN" ? <>
          <p className="mt-2 font-medium">{t("missingLocalEntry")}</p>
          <p className="mt-1 text-sm">{t("rebuildFailed")}</p>
          {orphanedChoice?.entityType === "logbook-entry" && orphanedChoice.entityId === issue.entityId ? <div className="mt-3 rounded-xl border border-amber-400 bg-white p-3">
            <p className="break-words text-sm font-medium">{t(orphanedChoice.mutationIds.length > 1 ? "abandonOther" : "abandonOne", { count: orphanedChoice.mutationIds.length, id: issue.entityId })}</p>
            <p className="mt-1 text-sm text-slate-700">{t("noEntryChange")}</p>
            <div className="mt-3 flex gap-2"><button className="rounded-xl bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={resolving !== null} onClick={() => void confirmOrphanedAbandonment()}>{t("confirmAbandon")}</button><button className="rounded-xl border border-slate-500 bg-white px-4 py-2 font-medium text-slate-950 disabled:opacity-50" disabled={resolving !== null} onClick={() => setOrphanedChoice(null)}>{t("cancel")}</button></div>
          </div> : <button className="mt-3 rounded-xl border border-amber-700 bg-white px-4 py-2 font-medium text-amber-950 disabled:opacity-50" disabled={resolving !== null} onClick={() => void prepareOrphanedLogbookEntryAbandonment(issue.entityId)}>{t("abandonSync")}</button>}
        </> : issue.businessCode === "DUPLICATE_REGISTRATION" ? <>
          <p className="mt-2 text-sm">{t("duplicateReg")}</p>
          <Link className="mt-2 inline-block underline" href={loadBalloonRegistry().balloons.some(({ id }) => id === issue.entityId) ? `/more/profile/balloons/${encodeURIComponent(issue.entityId)}/edit` : "/more/profile/balloons"}>{t("editAffected")}</Link>
          {issue.resolution === "DUPLICATE_REGISTRATION" && <button className="ml-3 mt-3 rounded-xl border px-4 py-2 disabled:opacity-50" disabled={resolving !== null} onClick={() => void resolve(issue, "BUSINESS")}>{t("retryResolved")}</button>}
        </> : issue.resolution === "REVISION" ? <div className="mt-4 flex flex-wrap gap-2">
          <button className="rounded-xl bg-slate-900 px-4 py-2 text-white disabled:opacity-50" disabled={resolving !== null} onClick={() => void resolve(issue, "LOCAL")}>{t("keepMine")}</button>
          <button className="rounded-xl border border-slate-400 bg-white px-4 py-2 disabled:opacity-50" disabled={resolving !== null} onClick={() => void resolve(issue, "SERVER")}>{t("useCloud")}</button>
        </div> : <p className="mt-2 text-sm">{t("noSafeResolution")}</p>}
      </article>; })}
    </section>}
  </main>;
}
