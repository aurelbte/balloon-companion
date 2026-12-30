import type { AuthSnapshot } from "./types.ts";

export const AUTH_ENTRY_ROUTE = "/auth";
export const AUTH_SIGN_UP_ROUTE = "/auth/sign-up";
export const AUTH_SIGN_IN_ROUTE = "/auth/sign-in";
export const AUTH_CONTINUE_ROUTE = "/more";

/** Continuer sans compte ne crée pas de session utilisateur. */
export function continueWithoutAccount(): AuthSnapshot {
  return { state: "SIGNED_OUT", user: null };
}


const GUEST_CHOICE_KEY = "balloon-companion-guest-choice-v1";

export function hasGuestChoice(): boolean {
  try {
    return window.sessionStorage.getItem(GUEST_CHOICE_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberGuestChoice(active: boolean): void {
  try {
    if (active) window.sessionStorage.setItem(GUEST_CHOICE_KEY, "1");
    else window.sessionStorage.removeItem(GUEST_CHOICE_KEY);
  } catch {
    // Le choix reste utilisable en mémoire si Safari refuse le stockage.
  }
}
