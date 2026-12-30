import type { KeyValueStorage } from "./deviceIdentity.ts";
import type { AuthProvider, AuthSnapshot, BalloonUser } from "./types.ts";

export const LOCAL_AUTH_SESSION_STORAGE_KEY = "balloon-companion-auth-session-v1";

function parseLocalUser(raw: string | null): BalloonUser | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const user = value as Partial<BalloonUser>;
    if (![user.id, user.email, user.firstName, user.lastName].every((field) => typeof field === "string") || !user.id?.trim()) return null;
    return user as BalloonUser;
  } catch {
    return null;
  }
}

export function saveLocalAuthSession(storage: KeyValueStorage, user: BalloonUser): void {
  storage.setItem(LOCAL_AUTH_SESSION_STORAGE_KEY, JSON.stringify(user));
}

export function clearLocalAuthSession(storage: KeyValueStorage): void {
  storage.removeItem?.(LOCAL_AUTH_SESSION_STORAGE_KEY);
}

/** Restaure l'authentification sans coupler l'application à Supabase. */
export async function restoreAuthSnapshot(input: Readonly<{
  provider: AuthProvider;
  storage: KeyValueStorage;
  online: boolean;
  isCurrent?: () => boolean;
  // Le fournisseur peut différer la transition tant qu’un vol est actif.
  persist?: boolean;
  timeoutMs?: number;
}>): Promise<AuthSnapshot> {
  const localUser = parseLocalUser(input.storage.getItem(LOCAL_AUTH_SESSION_STORAGE_KEY));
  if (!input.online) {
    return localUser
      ? { state: "OFFLINE_SESSION", user: localUser }
      : { state: "SIGNED_OUT", user: null };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const restoration = input.provider.restoreSession();
    const user = input.timeoutMs === undefined ? await restoration : await Promise.race([
      restoration,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("AUTH_RESTORE_TIMEOUT")), input.timeoutMs);
      }),
    ]);
    if (input.isCurrent?.() === false) return { state: "UNKNOWN", user: null };
    if (!user) {
      // An expired cloud session is not an explicit local logout.
      return localUser ? { state: "OFFLINE_SESSION", user: localUser } : { state: "SIGNED_OUT", user: null };
    }
    if (input.persist !== false) saveLocalAuthSession(input.storage, user);
    return { state: "SIGNED_IN", user };
  } catch {
    return localUser
      ? { state: "OFFLINE_SESSION", user: localUser }
      : { state: "UNKNOWN", user: null };
  } finally {
    clearTimeout(timer);
  }
}

