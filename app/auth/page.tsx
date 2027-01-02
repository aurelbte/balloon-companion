"use client";

import { useLanguage, LanguageSelector } from "../contexts/LanguageContext";
import Link from "next/link";
import LegacyFlightRecovery from "../components/auth/LegacyFlightRecovery";
import { useState } from "react";
import { useBalloonAuth } from "../contexts/AuthContext";
import {
  AUTH_SIGN_IN_ROUTE,
  AUTH_SIGN_UP_ROUTE,
} from "../lib/auth/entry.ts";
import styles from "./Auth.module.css";

export default function AuthEntryPage() {
  const { auth: authText } = useLanguage();
  const auth = useBalloonAuth();
  const [signingOut, setSigningOut] = useState(false);
  const displayName = [auth.user?.firstName, auth.user?.lastName].filter(Boolean).join(" ");

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await auth.signOut();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <main className={styles.screen}>
      <section className={styles.entry} aria-labelledby="auth-title">
        <div className={styles.brand} aria-hidden="true">BC</div>
        <header>
          <p className={styles.eyebrow}>Balloon Companion</p>
          <h1 id="auth-title">Balloon Companion</h1>
          <p className={styles.tagline}>{authText("tagline")}</p>
        </header>
        {auth.state === "UNKNOWN" ? (
          <p className={styles.authLoading} aria-live="polite">{authText("checking")}</p>
        ) : auth.state === "SIGNED_OUT" ? (
          <div className={styles.actions}>
            <LanguageSelector />
            <Link className={styles.primaryAction} href={AUTH_SIGN_UP_ROUTE}>{authText("signUp")}</Link>
            <Link className={styles.secondaryAction} href={AUTH_SIGN_IN_ROUTE}>{authText("signIn")}</Link>
            <Link href="/auth/forgot-password">{authText("forgot")}</Link>
            <LegacyFlightRecovery />
          </div>
        ) : (
          <div className={styles.signedInAccount}>
            {displayName && <strong>{displayName}</strong>}
            <span>{auth.user?.email}</span>
            <em>{auth.state === "OFFLINE_SESSION" ? authText("offline") : authText("signedIn")}</em>
            <button type="button" disabled={signingOut} onClick={() => void handleSignOut()}>
              {signingOut ? authText("signingOut") : authText("signOut")}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
