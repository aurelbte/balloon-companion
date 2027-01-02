"use client";

import { useClock } from "../hooks/useClock";
import { useLanguage } from "../contexts/LanguageContext";
import { ChevronRight, RefreshCw, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import NavigationBar from "../components/NavigationBar";
import WhatsNewBadge from "../components/WhatsNewBadge";
import { synchronizeCloudNowThroughRuntimeController } from "../components/cloud/CloudSyncRuntime";
import { useBalloonAuth } from "../contexts/AuthContext";
import { AUTH_SIGN_IN_ROUTE } from "../lib/auth/entry";
import { useCloudSyncVerdict } from "../lib/useCloudSyncVerdict.ts";
import styles from "./More.module.css";

export default function MorePage() {
  const { common, auth: authText, more, formats } = useLanguage();
  const { clock } = useClock();
  const auth = useBalloonAuth();
  const [signingOut, setSigningOut] = useState(false);
  const verdict = useCloudSyncVerdict(auth.user?.id ? `USER:${auth.user.id}` : null);
  const [actionError, setActionError] = useState(false);
  const displayName = [auth.user?.firstName, auth.user?.lastName].filter(Boolean).join(" ");

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await auth.signOut();
    } finally {
      setSigningOut(false);
    }
  }

  async function handleSynchronizeNow() {
    if (verdict.state === "SYNCING") return;
    setActionError(false);
    try { await synchronizeCloudNowThroughRuntimeController(); }
    catch { setActionError(true); }
  }

  return <main className={styles.screen}><div className={styles.layout}>
    <header><p className={styles.eyebrow}>Balloon Companion</p><h1 className={styles.title}>{common("more")}</h1></header>
    <section className={styles.accountCard} aria-label={more("account")} aria-busy={auth.state === "UNKNOWN"}>
      <h2>{more("account")}</h2>
      {auth.flightProtected && <p role="status">{more("protectedFlight")}</p>}
      {auth.state === "UNKNOWN" ? (
        <p className={styles.authLoading}>{authText("checking")}</p>
      ) : (
        <div className={styles.accountIdentity}>
          {displayName && <strong>{displayName}</strong>}
          <span>{auth.user?.email}</span>
          <em>{auth.state === "OFFLINE_SESSION" ? more("offlineSync") : authText("signedIn")}</em>
          {auth.state === "OFFLINE_SESSION" && !auth.flightProtected && <Link href={AUTH_SIGN_IN_ROUTE}>{more("reconnect")}</Link>}
          <button type="button" disabled={signingOut || auth.flightProtected} onClick={() => void handleSignOut()}>
            {signingOut ? authText("signingOut") : authText("signOut")}
          </button>
        </div>
      )}
    </section>
    <Link href="/more/profile" className={styles.card}><div><h2>{more("profile")}</h2><p>{more("experience")}</p></div><ChevronRight size={18} aria-hidden="true" /></Link>
    <Link href="/more/friends" className={styles.card}><Users size={20} aria-hidden="true" /><div className={styles.cardContent}><h2>{more("friends")}</h2><p>{more("contacts")}</p></div><ChevronRight size={18} aria-hidden="true" /></Link>
    <Link href="/more/profile/balloons" className={styles.card}><div><h2>{more("balloons")}</h2><p>{more("equipment")}</p></div><ChevronRight size={18} aria-hidden="true" /></Link>
    <Link href="/more/settings" className={styles.card}><div><h2>{common("settings")}</h2><p>{more("behaviour")}</p></div><ChevronRight size={18} aria-hidden="true" /></Link>
    <Link href="/more/sources" className={styles.card}>
      <div className={styles.cardContent}>
        <h2>{more("sources")}</h2>
        <p>{more("legal")}</p>
      </div>
      <ChevronRight size={18} aria-hidden="true" />
    </Link>
    <Link href="/more/whats-new" className={styles.card}>
      <div className={styles.cardContent}>
        <h2>{common("news")}</h2>
        <p>{more("updates")}</p>
      </div>
      <WhatsNewBadge />
      <ChevronRight size={18} aria-hidden="true" />
    </Link>
    {auth.localDataImportNotice && <Link href="/more/cloud-sync" className={styles.card}>
      <div><h2>{more("history")}</h2><p>{auth.localDataImportNotice}</p></div>
    </Link>}
    <section className={styles.syncNow} aria-live="polite">
      <button type="button" disabled={verdict.state === "SYNCING" || auth.state !== "SIGNED_IN"} onClick={() => void handleSynchronizeNow()}>
        <RefreshCw size={19} aria-hidden="true" className={verdict.state === "SYNCING" ? styles.syncingIcon : undefined} />
        {verdict.state === "SYNCING" ? more("syncing") : more("syncNow")}
      </button>
      <p>{more(verdict.state)}</p>
      {verdict.verifiedAt && <p>{more("verified", { date: clock(formats.dateTime.format(new Date(verdict.verifiedAt))) })}</p>}
      {verdict.bootstrapAt && <p>{more("bootstrap", { date: clock(formats.dateTime.format(new Date(verdict.bootstrapAt))) })}</p>}
      {actionError && <p className={styles.syncError}>{more("syncFailed")}</p>}
      <p>{more("documents")}</p>
      <Link href="/more/cloud-sync">{more("details")}</Link>
    </section>
  </div><NavigationBar activeItem="Plus" /></main>;
}
