"use client";

import React, { useState } from "react";
import { useI18n } from "@/lib/i18nContext";
import type { Me } from "@/lib/clientAuth";
import { buttonStyle, errorColor, formStyle, headingStyle, inputStyle, mono, noteStyle, panelStyle } from "./panelStyles";

/** Email and password sign-in (AUTH_MODE=supabase) through POST /api/auth/login. */
export default function LoginPanel({ me, onSignedIn }: { me: Me | null; onSignedIn: () => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (me && (me.mode !== "supabase" || !me.configured)) {
    return (
      <div style={panelStyle}>
        <p style={noteStyle}>{t("auth.notConfigured")}</p>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setPassword("");
        onSignedIn();
      } else {
        setError(`${res.status}: ${data.error ?? "error"}`);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={panelStyle}>
      <form onSubmit={submit} style={{ ...formStyle, maxWidth: "420px" }}>
        <div style={headingStyle}>{t("auth.title")}</div>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("auth.email")}
          aria-label={t("auth.email")}
          autoComplete="username"
          required
          style={inputStyle}
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("auth.password")}
          aria-label={t("auth.password")}
          autoComplete="current-password"
          required
          style={inputStyle}
        />
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <button type="submit" disabled={busy || !email || !password} style={buttonStyle}>
            {busy ? t("auth.submitting") : t("auth.submit")}
          </button>
          {error && <span style={{ ...mono, fontSize: "12px", color: errorColor }}>{error}</span>}
        </div>
      </form>
      <p style={noteStyle}>{t("auth.note")}</p>
    </div>
  );
}
