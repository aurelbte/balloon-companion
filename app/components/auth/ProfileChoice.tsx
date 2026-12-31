"use client";

import Image from "next/image";
import LegacyFlightRecovery from "./LegacyFlightRecovery";
import Link from "next/link";
import styles from "../cockpit/Cockpit.module.css";

export default function ProfileChoice() {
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
      <h1>Bienvenue</h1>
      <div className={styles.welcomeActions}>
        <Link href="/auth/sign-in">Se connecter</Link>
        <Link href="/auth/sign-up">Créer un compte</Link>
        <Link href="/auth/forgot-password">Mot de passe oublié ?</Link>
        <LegacyFlightRecovery />
      </div>
    </section>
  </main>;
}
