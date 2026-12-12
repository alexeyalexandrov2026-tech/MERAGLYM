/**
 * Browser-side view of who is signed in (GET /api/me) and the headers API
 * calls need. In AUTH_MODE=supabase the session is an httpOnly cookie, sent
 * automatically; in AUTH_MODE=token the admin token typed into the jobs panel
 * is kept for this tab in sessionStorage and sent as x-admin-token.
 */
import type { Role } from "@/lib/roles";

export type Me = {
  mode: "token" | "supabase";
  configured: boolean;
  user: { id: string; email: string; role: Role; kind: "user" | "token" } | null;
  status: string;
};

export const TOKEN_KEY = "meraglym.jobsAdminToken";

export function storedToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(TOKEN_KEY);
}

export function storeToken(value: string): void {
  if (value) window.sessionStorage.setItem(TOKEN_KEY, value);
  else window.sessionStorage.removeItem(TOKEN_KEY);
}

/** Headers for an API call: the admin token in token mode, nothing otherwise. */
export function authHeaders(mode: Me["mode"] | undefined): Record<string, string> {
  if (mode !== "token") return {};
  const token = storedToken();
  return token ? { "x-admin-token": token } : {};
}

export async function fetchMe(): Promise<Me | null> {
  try {
    // Ask once without a token to learn the mode, then with it in token mode.
    let res = await fetch("/api/me", { cache: "no-store" });
    if (!res.ok) return null;
    let me = (await res.json()) as Me;
    const headers = authHeaders(me.mode);
    if (me.mode === "token" && headers["x-admin-token"]) {
      res = await fetch("/api/me", { cache: "no-store", headers });
      if (res.ok) me = (await res.json()) as Me;
    }
    return me;
  } catch {
    return null;
  }
}
