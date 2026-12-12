"use client";

import React, { useState } from "react";
import { useI18n } from "@/lib/i18nContext";
import { apiFetch } from "@/lib/clientAuth";
import { boxStyle, buttonStyle, inputStyle } from "./AuthBar";

export type CaseRow = {
  id: number;
  title: string;
  legalBasis: string;
  status: "OPEN" | "CLOSED";
  ownerEmail: string | null;
  jobCount: number;
  createdAt: string;
};

const mono: React.CSSProperties = { fontFamily: "var(--font-mono)" };

/** The caller's cases: open a new one with its legal basis, close or reopen one. */
export default function CasesPanel({
  cases,
  onChanged,
  showOwner,
}: {
  cases: CaseRow[];
  onChanged: (selectId?: number) => void;
  showOwner: boolean;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [legalBasis, setLegalBasis] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch("/api/cases", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, legalBasis }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(`${res.status}: ${data.error ?? "error"}`);
        return;
      }
      setTitle("");
      setLegalBasis("");
      onChanged(data.id);
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (id: number, status: "OPEN" | "CLOSED") => {
    const res = await apiFetch(`/api/cases/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setMessage(`${res.status}: ${data.error ?? "error"}`);
    }
    onChanged();
  };

  return (
    <div style={boxStyle}>
      <div style={{ ...mono, color: "var(--text-accent)", fontSize: "14px" }}>{t("access.cases")}</div>
      {cases.length === 0 && <div style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("access.noCases")}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        {cases.map((c) => (
          <div key={c.id} style={{ ...mono, fontSize: "12px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ color: "var(--text-secondary)" }}>#{c.id}</span>
            <span style={{ color: c.status === "OPEN" ? "var(--text-primary)" : "var(--text-secondary)" }}>{c.title}</span>
            {c.status === "CLOSED" && <span style={{ color: "var(--text-secondary)" }}>[{t("access.closed")}]</span>}
            <span style={{ color: "var(--text-secondary)" }} title={c.legalBasis}>
              {c.jobCount} {t("access.jobsInCase")}
            </span>
            {showOwner && c.ownerEmail && (
              <span style={{ color: "var(--text-secondary)" }}>
                {t("access.owner")}: {c.ownerEmail}
              </span>
            )}
            <button
              type="button"
              onClick={() => void setStatus(c.id, c.status === "OPEN" ? "CLOSED" : "OPEN")}
              style={{ ...buttonStyle, padding: "2px 8px", fontSize: "11px" }}
            >
              {c.status === "OPEN" ? t("access.close") : t("access.reopen")}
            </button>
          </div>
        ))}
      </div>
      <form onSubmit={create} style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "8px" }}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("access.caseTitle")}
          aria-label={t("access.caseTitle")}
          maxLength={200}
          style={{ ...inputStyle, maxWidth: "480px" }}
        />
        <textarea
          value={legalBasis}
          onChange={(e) => setLegalBasis(e.target.value)}
          placeholder={t("access.legalBasis")}
          aria-label={t("access.legalBasis")}
          maxLength={2000}
          rows={2}
          style={{ ...inputStyle, resize: "vertical", maxWidth: "720px" }}
        />
        <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <button type="submit" disabled={busy || title.trim().length < 3 || legalBasis.trim().length < 10} style={buttonStyle}>
            {t("access.openCase")}
          </button>
          {message && <span style={{ ...mono, fontSize: "12px", color: "#ff5555" }}>{message}</span>}
        </div>
      </form>
    </div>
  );
}
