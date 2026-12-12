"use client";

/**
 * Browser side of sign-in (see src/lib/auth.ts for the server side).
 *
 * The server says which mode it runs in at /api/auth/session. In token mode
 * the admin token typed into the jobs panel is kept in sessionStorage and sent
 * as `x-admin-token`. In supabase mode the Supabase client keeps the session in
 * localStorage, refreshes it, and finishes email-link sign-ins from the URL;
 * every API call carries its current access token as a Bearer token.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type SessionInfo = {
  mode: "token" | "supabase";
  supabase: { url: string; publishableKey: string } | null;
  actor: { kind: "token" | "user"; role: "VIEWER" | "ANALYST" | "ADMIN"; email: string | null } | null;
  problem: string | null;
};

const TOKEN_KEY = "meraglym.jobsAdminToken";
let mode: SessionInfo["mode"] = "token";
let client: SupabaseClient | null = null;
let clientKey = "";

export function storedAdminToken(): string {
  return typeof window === "undefined" ? "" : (window.sessionStorage.getItem(TOKEN_KEY) ?? "");
}

export function storeAdminToken(value: string): void {
  if (value) window.sessionStorage.setItem(TOKEN_KEY, value);
  else window.sessionStorage.removeItem(TOKEN_KEY);
}

/** The browser Supabase client for this project, created once. */
export async function supabaseClient(config: { url: string; publishableKey: string }): Promise<SupabaseClient> {
  const key = `${config.url}|${config.publishableKey}`;
  if (client && clientKey === key) return client;
  const { createClient } = await import("@supabase/supabase-js");
  client = createClient(config.url, config.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
  });
  clientKey = key;
  return client;
}

/** Headers that identify the caller to our API. */
export async function authHeaders(): Promise<Record<string, string>> {
  if (mode === "supabase") {
    if (!client) return {};
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token;
    return token ? { authorization: `Bearer ${token}` } : {};
  }
  const token = storedAdminToken();
  return token ? { "x-admin-token": token } : {};
}

/** fetch() with the caller's credentials and no caching. */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = { ...(await authHeaders()), ...(init.headers as Record<string, string> | undefined) };
  return fetch(input, { ...init, headers, cache: "no-store" });
}

/**
 * Reads the mode from the server and, in supabase mode, starts the client
 * (which completes an email-link sign-in found in the URL) before asking
 * the server who the caller is.
 */
export async function loadSession(): Promise<SessionInfo> {
  const first = (await (await fetch("/api/auth/session", { cache: "no-store" })).json()) as SessionInfo;
  mode = first.mode;
  if (first.mode === "supabase" && first.supabase) {
    await supabaseClient(first.supabase);
  }
  const res = await apiFetch("/api/auth/session");
  return (await res.json()) as SessionInfo;
}
