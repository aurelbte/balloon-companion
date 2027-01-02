"use client";

import { useLanguage, LanguageSelector } from "../../contexts/LanguageContext";
import Image from "next/image";
import LegacyFlightRecovery from "./LegacyFlightRecovery";
import Link from "next/link";
import styles from "../cockpit/Cockpit.module.css";

export default function ProfileChoice() {
  const { auth: authText } = useLanguage();
  return <main className={styles.welcomeScreen}>
    <section className={styles.welcomePanel} style={{ overflowY: "auto" }}>
      <Image
        className={styles.welcomeLogo}
        src="/branding/balloon-companion-logo-account.png"
        alt="Balloon Companion"
        width={1842}
        height={854}
        priority
      />
      <h1>{authText("welcome")}</h1>
      <LanguageSelector />
      <div className={styles.welcomeActions}>
        <Link href="/auth/sign-in">{authText("signIn")}</Link>
        <Link href="/auth/sign-up">{authText("signUp")}</Link>
        <Link href="/auth/forgot-password">{authText("forgot")}</Link>
        <LegacyFlightRecovery />
      </div>
    </section>
  </main>;
}
