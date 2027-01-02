"use client";

import { useLanguage, LanguageSelector } from "../../contexts/LanguageContext";
import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { useBalloonAuth } from "../../contexts/AuthContext.tsx";
import { AUTH_ENTRY_ROUTE, AUTH_SIGN_IN_ROUTE } from "../../lib/auth/entry.ts";
import { type SignUpDraft, type SignUpField, validateSignUpDraft } from "../../lib/auth/signUpForm.ts";
import styles from "./SignUp.module.css";

const initialDraft: SignUpDraft = {
  firstName: "",
  lastName: "",
  email: "",
  password: "",
  passwordConfirmation: "",
};

export default function SignUpPage() {
  const { auth: authText, register } = useLanguage();
  const auth = useBalloonAuth();
  const [draft, setDraft] = useState(initialDraft);
  const [touched, setTouched] = useState<Partial<Record<SignUpField, boolean>>>({});
  const [placeholderSuccess, setPlaceholderSuccess] = useState(false);
  const [submitError, setSubmitError] = useState<{ message: string; code: string; status: string } | true | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const validation = validateSignUpDraft(draft, authText);
  const update = (field: SignUpField, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
    setPlaceholderSuccess(false);
    setSubmitError(null);
  };
  const field = (name: SignUpField, label: string, options: Readonly<{ type?: string; autoComplete?: string; inputMode?: "email" }> = {}) => {
    const error = touched[name] ? validation.errors[name] : undefined;
    return (
      <label className={styles.field}>
        <span>{label}</span>
        <input
          name={name}
          type={options.type ?? "text"}
          autoComplete={options.autoComplete}
          inputMode={options.inputMode}
          value={draft[name]}
          required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${name}-error` : undefined}
          onBlur={() => setTouched((current) => ({ ...current, [name]: true }))}
          onChange={(event) => update(name, event.target.value)}
        />
        <small id={`${name}-error`} className={styles.error}>{error ?? "\u00a0"}</small>
      </label>
    );
  };
  return (
    <main className={styles.screen}>
      <section className={styles.panel} aria-labelledby="sign-up-title">
        <Link className={styles.backLink} href={AUTH_ENTRY_ROUTE}>← {authText("back")}</Link>
        <Image
          className={styles.logo}
          src="/branding/balloon-companion-logo-account.png"
          alt="Balloon Companion"
          width={1842}
          height={854}
          priority
        />
        <LanguageSelector />
        <h1 id="sign-up-title">{authText("signUp")}</h1>
        <form
          className={styles.form}
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            setTouched({ firstName: true, lastName: true, email: true, password: true, passwordConfirmation: true });
            if (!validation.valid) return;
            setSubmitting(true);
            setSubmitError(null);
            try {
              const id = await auth.signUp(validation.value);
              register(id);
              setDraft((current) => ({ ...current, firstName: validation.value.firstName, lastName: validation.value.lastName, email: validation.value.email }));
              setPlaceholderSuccess(true);
            } catch (error) {
              if (error instanceof Error && "code" in error && "status" in error) {
                setSubmitError({ message: error.message, code: String(error.code ?? "null"), status: String(error.status ?? "null") });
              } else {
                setSubmitError(true);
              }
            } finally {
              setSubmitting(false);
            }
          }}
        >
          <div className={styles.nameGrid}>
            {field("firstName", authText("firstName"), { autoComplete: "given-name" })}
            {field("lastName", authText("lastName"), { autoComplete: "family-name" })}
          </div>
          {field("email", authText("email"), { type: "email", autoComplete: "email", inputMode: "email" })}
          {field("password", authText("password"), { type: "password", autoComplete: "new-password" })}
          {field("passwordConfirmation", authText("confirmation"), { type: "password", autoComplete: "new-password" })}
          <button className={styles.submit} type="submit" disabled={!validation.valid || submitting}>{submitting ? authText("creating") : authText("create")}</button>
          {placeholderSuccess && <p className={styles.success} role="status">{authText("activate")}</p>}
          {submitError && <p className={styles.error} role="alert">{submitError === true ? authText("createFailed") : authText("diagnostic", submitError)}</p>}
        </form>
        <Link className={styles.signInLink} href={AUTH_SIGN_IN_ROUTE}>{authText("already")}</Link>
      </section>
    </main>
  );
}
