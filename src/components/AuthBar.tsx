"use client";

import React, { useState } from "react";
import { useI18n } from "@/lib/i18nContext";
import { storeAdminToken, storedAdminToken, supabaseClient, type SessionInfo } from "@/lib/clientAuth";

const mono: React.CSSProperties = { fontFamily: "var(--font-mono)" };
export const inputStyle: React.CSSProperties = {
  ...mono,
  background: "var(--bg-panel)",
  border: "1px solid var(--border-primary)",
  color: "var(--text-primary)",
  padding: "6px 8px",
  fontSize: "12px",
};
export const buttonStyle: React.CSSProperties = {
  ...mono,
  background: "transparent",
  border: "1px solid var(--border-highlight)",
  color: "var(--text-accent)",
  padding: "6px 12px",
  fontSize: "12px",
  cursor: "pointer",
};
export const boxStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  padding: "16px",
  marginBottom: "24px",
  border: "1px solid var(--border-primary)",
  background: "var(--bg-panel)",
};

/**
 * Who is signed in, and the way to sign in or out. `onChange` is called after
 * the credentials change so the panel can reload the session.
 */
export default function AuthBar({ session, onChange }: { session: SessionInfo; onChange: () => void }) {
  const { t } = useI18n();
  const [token, setToken] = useState(storedAdminToken);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  if (session.mode === "token") {
    const rejected = Boolean(token) && !session.actor;
    return (
      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", marginBottom: "16px" }}>
        <input
          type="password"
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            storeAdminToken(e.target.value);
          }}
          onBlur={onChange}
          onKeyDown={(e) => e.key === "Enter" && onChange()}
          placeholder={t("jobsPanel.token")}
          autoComplete="off"
          style={{ ...inputStyle, width: "260px" }}
          aria-label={t("jobsPanel.token")}
          aria-invalid={rejected}
        />
        {rejected && <span style={{ color: "#ff5555", fontSize: "0.75rem" }}>{t("jobsPanel.tokenInvalid")}</span>}
        {!token && <span style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("access.tokenNote")}</span>}
      </div>
    );
  }

  if (!session.supabase) {
    return <p style={{ ...mono, color: "#ff5555", fontSize: "12px" }}>{t("access.notConfigured")}</p>;
  }
  const config = session.supabase;

  if (session.actor) {
    const signOut = async () => {
      const client = await supabaseClient(config);
      await client.auth.signOut();
      onChange();
    };
    return (
      <div style={{ ...mono, display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap", marginBottom: "16px", fontSize: "12px" }}>
        <span style={{ color: "var(--text-secondary)" }}>{t("access.signedInAs")}</span>
        <span style={{ color: "var(--text-primary)" }}>{session.actor.email}</span>
        <span style={{ color: "var(--text-accent)" }}>
          [{t("access.role")}: {session.actor.role}]
        </span>
        <button type="button" onClick={signOut} style={{ ...buttonStyle, padding: "3px 8px" }}>
          {t("access.signOut")}
        </button>
      </div>
    );
  }

  const run = async (action: "password" | "link") => {
    setBusy(true);
    setNote(null);
    try {
      const client = await supabaseClient(config);
      if (action === "password") {
        const { error } = await client.auth.signInWithPassword({ email, password });
        if (error) setNote({ ok: false, text: error.message });
        else onChange();
      } else {
        const { error } = await client.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: window.location.origin, shouldCreateUser: true },
        });
        setNote(error ? { ok: false, text: error.message } : { ok: true, text: t("access.linkSent") });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(password ? "password" : "link");
      }}
      style={boxStyle}
    >
      <div style={{ ...mono, color: "var(--text-accent)", fontSize: "14px" }}>{t("access.signInTitle")}</div>
      {session.problem && <span style={{ ...mono, fontSize: "12px", color: "#ff5555" }}>{session.problem}</span>}
      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("access.email")}
          aria-label={t("access.email")}
          autoComplete="email"
          required
          style={{ ...inputStyle, width: "240px" }}
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("access.password")}
          aria-label={t("access.password")}
          autoComplete="current-password"
          style={{ ...inputStyle, width: "180px" }}
        />
        <button type="submit" disabled={busy || !email || !password} style={buttonStyle}>
          {t("access.signIn")}
        </button>
        <button type="button" disabled={busy || !email} onClick={() => void run("link")} style={buttonStyle}>
          {t("access.sendLink")}
        </button>
      </div>
      <span style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("access.anonymousNote")}</span>
      {note && <span style={{ ...mono, fontSize: "12px", color: note.ok ? "var(--text-accent)" : "#ff5555" }}>{note.text}</span>}
    </form>
  );
}
