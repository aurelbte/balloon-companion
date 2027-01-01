import { translator } from "../i18n/messages.ts";

export type SignInDraft = Readonly<{
  email: string;
  password: string;
}>;

export type SignInErrors = Partial<Record<keyof SignInDraft, string>>;

export type SignInValidation = Readonly<{
  valid: boolean;
  errors: SignInErrors;
  value: SignInDraft;
}>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateSignInDraft(draft: SignInDraft, t = translator("fr", "auth")): SignInValidation {
  const email = draft.email.trim().toLocaleLowerCase("fr-FR");
  const errors: SignInErrors = {};
  if (!email) errors.email = t("emailRequired");
  else if (!EMAIL_PATTERN.test(email)) errors.email = t("emailInvalid");
  if (!draft.password) errors.password = t("passwordRequired");
  return {
    valid: Object.keys(errors).length === 0,
    errors,
    value: { email, password: draft.password },
  };
}

