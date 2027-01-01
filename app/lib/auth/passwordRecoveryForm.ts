import { translator } from "../i18n/messages.ts";

export type PasswordRecoveryDraft = Readonly<{
  password: string;
  passwordConfirmation: string;
}>;

export function normalizeRecoveryEmail(value: string): string | null {
  const email = value.trim().toLocaleLowerCase("fr-FR");
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function validatePasswordRecoveryDraft(draft: PasswordRecoveryDraft, t = translator("fr", "auth")): Readonly<{
  valid: boolean;
  passwordError?: string;
  confirmationError?: string;
}> {
  const passwordError = !draft.password
    ? t("passwordRequired")
    : draft.password.length < 8
      ? t("tooShort")
      : undefined;
  const confirmationError = !draft.passwordConfirmation
    ? t("confirmationRequired")
    : draft.passwordConfirmation !== draft.password
      ? t("different")
      : undefined;
  return { valid: !passwordError && !confirmationError, passwordError, confirmationError };
}
