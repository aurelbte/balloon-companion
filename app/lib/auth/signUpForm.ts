import { translator } from "../i18n/messages.ts";

export type SignUpDraft = Readonly<{
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  passwordConfirmation: string;
}>;

export type SignUpField = keyof SignUpDraft;
export type SignUpErrors = Partial<Record<SignUpField, string>>;

export type ValidatedSignUpDraft = Readonly<{
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}>;

export type SignUpValidation = Readonly<{
  valid: boolean;
  errors: SignUpErrors;
  value: ValidatedSignUpDraft;
}>;

const NAME_MAX_LENGTH = 80;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateSignUpDraft(draft: SignUpDraft, t = translator("fr", "auth")): SignUpValidation {
  const firstName = draft.firstName.trim();
  const lastName = draft.lastName.trim();
  const email = draft.email.trim().toLocaleLowerCase("fr-FR");
  const errors: SignUpErrors = {};

  if (!firstName) errors.firstName = t("firstRequired");
  else if (firstName.length > NAME_MAX_LENGTH) errors.firstName = t("firstLong");
  if (!lastName) errors.lastName = t("lastRequired");
  else if (lastName.length > NAME_MAX_LENGTH) errors.lastName = t("lastLong");
  if (!email) errors.email = t("emailRequired");
  else if (!EMAIL_PATTERN.test(email)) errors.email = t("emailInvalid");
  if (!draft.password) errors.password = t("passwordRequired");
  else if (draft.password.length < 8) errors.password = t("tooShort");
  if (!draft.passwordConfirmation) errors.passwordConfirmation = t("confirmationRequired");
  else if (draft.passwordConfirmation !== draft.password) errors.passwordConfirmation = t("different");

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    value: { firstName, lastName, email, password: draft.password },
  };
}

