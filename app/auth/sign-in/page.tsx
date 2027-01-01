"use client";

import { useLanguage, LanguageSelector } from "../../contexts/LanguageContext";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useBalloonAuth } from "../../contexts/AuthContext.tsx";
import { AUTH_ENTRY_ROUTE, AUTH_SIGN_UP_ROUTE } from "../../lib/auth/entry.ts";
import { validateSignInDraft } from "../../lib/auth/signInForm.ts";
import styles from "./SignIn.module.css";

export default function SignInPage() {
  const { auth: authText } = useLanguage();
  const auth = useBalloonAuth();
  const router = useRouter();
  const [draft, setDraft] = useState({ email: "", password: "" });
  const [touched, setTouched] = useState({ email: false, password: false });
  const [submitError, setSubmitError] = useState<{ message: string; code: string; status: string } | true | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const validation = validateSignInDraft(draft, authText);
  return (
    <main className={styles.screen}>
      <section className={styles.panel} aria-labelledby="sign-in-title">
        <Link className={styles.backLink} href={AUTH_ENTRY_ROUTE}>← {authText("back")}</Link>
        <p className={styles.eyebrow}>Balloon Companion</p>
        <LanguageSelector />
        <h1 id="sign-in-title">{authText("signIn")}</h1>
        <form
          className={styles.form}
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            setTouched({ email: true, password: true });
            if (!validation.valid) return;
            setSubmitting(true);
            setSubmitError(null);
            try {
              await auth.signIn(validation.value);
              router.replace("/more");
            } catch {
              setSubmitError(true);
              setSubmitting(false);
            }
          }}
        >
          <label className={styles.field}>
            <span>{authText("email")}</span>
            <input
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              value={draft.email}
              aria-invalid={touched.email && Boolean(validation.errors.email)}
              aria-describedby={touched.email && validation.errors.email ? "email-error" : undefined}
              onBlur={() => setTouched((current) => ({ ...current, email: true }))}
              onChange={(event) => { setDraft((current) => ({ ...current, email: event.target.value })); setSubmitError(null); }}
            />
            <small id="email-error" className={styles.error}>{touched.email ? validation.errors.email ?? "\u00a0" : "\u00a0"}</small>
          </label>
          <label className={styles.field}>
            <span>{authText("password")}</span>
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={draft.password}
              aria-invalid={touched.password && Boolean(validation.errors.password)}
              aria-describedby={touched.password && validation.errors.password ? "password-error" : undefined}
              onBlur={() => setTouched((current) => ({ ...current, password: true }))}
              onChange={(event) => { setDraft((current) => ({ ...current, password: event.target.value })); setSubmitError(null); }}
            />
            <small id="password-error" className={styles.error}>{touched.password ? validation.errors.password ?? "\u00a0" : "\u00a0"}</small>
          </label>
          <Link className={styles.forgot} href="/auth/forgot-password">{authText("forgot")}</Link>
          <button className={styles.submit} type="submit" disabled={!validation.valid || submitting}>{submitting ? authText("signingIn") : authText("signIn")}</button>
          {submitError && <p className={styles.error} role="alert">{authText("credentials")}</p>}
        </form>
        <Link className={styles.signUpLink} href={AUTH_SIGN_UP_ROUTE}>{authText("signUp")}</Link>
      </section>
    </main>
  );
}
