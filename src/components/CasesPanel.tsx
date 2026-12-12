"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18nContext";
import { authHeaders, type Me } from "@/lib/clientAuth";
import { CASE_TITLE_MAX, LEGAL_BASIS_MAX } from "@/lib/roles";
import {
  buttonStyle,
  errorColor,
  formStyle,
  headingStyle,
  inputStyle,
  mono,
  noteStyle,
  panelStyle,
} from "./panelStyles";

export type CaseRow = {
  id: number;
  title: string;
  legalBasis: string;
  status: "OPEN" | "CLOSED";
  ownerId: string;
  createdAt: string;
  closedAt: string | null;
  owner?: { email: string };
  _count?: { jobs: number };
};

/** Cases (ANALYST: own; ADMIN: all): open one with a legal basis, close or reopen it. */
export default function CasesPanel({ me }: { me: Me | null }) {
  const { t } = useI18n();
  const mode = me?.mode;
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [legalBasis, setLegalBasis] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/cases", { cache: "no-store", headers: authHeaders(mode) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setCases(data as CaseRow[]);
      else setMessage({ ok: false, text: `${res.status}: ${data.error ?? "error"}` });
    } catch (err) {
      setMessage({ ok: false, text: String(err) });
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/cases", {
        method: "POST",
        headers: { "content-type": "application/json", ...authHeaders(mode) },
        body: JSON.stringify({ title, legalBasis }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMessage({ ok: true, text: `${t("casesPanel.created")} #${data.id}` });
        setTitle("");
        setLegalBasis("");
        void load();
      } else {
        setMessage({ ok: false, text: `${res.status}: ${data.error ?? "error"}` });
      }
    } catch (err) {
      setMessage({ ok: false, text: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (c: CaseRow, status: "OPEN" | "CLOSED") => {
    const res = await fetch(`/api/cases/${c.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", ...authHeaders(mode) },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setMessage({ ok: false, text: `${res.status}: ${data.error ?? "error"}` });
    }
    void load();
  };

  return (
    <div style={panelStyle}>
      <p style={noteStyle}>{t("casesPanel.note")}</p>
      <form onSubmit={create} style={formStyle}>
        <div style={headingStyle}>{t("casesPanel.newCase")}</div>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("casesPanel.caseTitle")}
          aria-label={t("casesPanel.caseTitle")}
          maxLength={CASE_TITLE_MAX}
          style={inputStyle}
        />
        <textarea
          value={legalBasis}
          onChange={(e) => setLegalBasis(e.target.value)}
          placeholder={t("casesPanel.legalBasis")}
          aria-label={t("casesPanel.legalBasis")}
          maxLength={LEGAL_BASIS_MAX}
          rows={3}
          style={{ ...inputStyle, resize: "vertical" }}
        />
        <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <button type="submit" disabled={busy || !title.trim() || !legalBasis.trim()} style={buttonStyle}>
            {busy ? t("casesPanel.creating") : t("casesPanel.create")}
          </button>
          {message && (
            <span style={{ ...mono, fontSize: "12px", color: message.ok ? "var(--text-accent)" : errorColor }}>
              {message.text}
            </span>
          )}
        </div>
      </form>

      <h2 style={{ ...mono, color: "var(--text-accent)", fontSize: "16px", marginBottom: "16px" }}>
        {t("casesPanel.title")} {cases.length}
      </h2>
      {loading && cases.length === 0 && <div style={{ ...mono, color: "var(--text-secondary)" }}>{t("casesPanel.loading")}</div>}
      {!loading && cases.length === 0 && <div style={{ ...mono, color: "var(--text-secondary)" }}>{t("casesPanel.none")}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {cases.map((c) => {
          const open = c.status === "OPEN";
          return (
            <div
              key={c.id}
              style={{
                padding: "14px 16px",
                background: "var(--bg-panel)",
                border: "1px solid var(--border-primary)",
                borderLeft: `3px solid ${open ? "var(--text-accent)" : "var(--text-secondary)"}`,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                <span style={{ ...mono, fontWeight: "bold", color: "var(--text-primary)" }}>
                  #{c.id} {c.title}
                </span>
                <span style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                  <span style={{ ...mono, fontSize: "12px", color: open ? "var(--text-accent)" : "var(--text-secondary)" }}>
                    [{open ? t("casesPanel.open") : t("casesPanel.closed")}]
                  </span>
                  <button
                    onClick={() => void setStatus(c, open ? "CLOSED" : "OPEN")}
                    style={{ ...buttonStyle, padding: "3px 8px" }}
                  >
                    {open ? t("casesPanel.close") : t("casesPanel.reopen")}
                  </button>
                </span>
              </div>
              <div style={{ marginTop: "8px", fontSize: "12px", color: "var(--text-secondary)", whiteSpace: "pre-wrap" }}>
                {c.legalBasis}
              </div>
              <div style={{ ...mono, marginTop: "8px", fontSize: "11px", color: "var(--text-secondary)", display: "flex", gap: "20px", flexWrap: "wrap" }}>
                <span>{t("jobsPanel.created")} {new Date(c.createdAt).toLocaleString()}</span>
                {c.owner && <span>{t("casesPanel.owner")} {c.owner.email}</span>}
                {c._count && <span>{t("casesPanel.jobs")} {c._count.jobs}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
