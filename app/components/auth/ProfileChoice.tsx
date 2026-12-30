"use client";

import Image from "next/image";
import Link from "next/link";
import styles from "../cockpit/Cockpit.module.css";

export default function ProfileChoice({ activateGuestMode }: { activateGuestMode: () => void }) {
  return <main className={styles.welcomeScreen}>
    <section className={styles.welcomePanel}>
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
        <button type="button" onClick={activateGuestMode}>Continuer en mode invité</button>
      </div>
    </section>
  </main>;
}
