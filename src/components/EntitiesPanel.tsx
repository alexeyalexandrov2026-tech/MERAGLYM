"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18nContext";
import { apiFetch, loadSession, type SessionInfo } from "@/lib/clientAuth";
import AuthBar, { boxStyle, buttonStyle, inputStyle } from "./AuthBar";
import EntityGraph from "./EntityGraph";

type EntityRow = { id: number; type: string; value: string; confidence: number; updatedAt: string; observations: number };
type Card = {
  entity: { id: number; type: string; value: string; confidence: number; reliability: number; metadata: unknown; updatedAt: string };
  observations: { id: number; timestamp: string; source: string | null; jobId: number | null; payload: unknown }[];
  relationships: {
    id: number;
    type: string;
    confidence: number;
    direction: "in" | "out";
    other: { id: number; type: string; value: string };
    jobId: number | null;
  }[];
};

const mono: React.CSSProperties = { fontFamily: "var(--font-mono)" };
const TYPES = ["Company", "Person", "Email", "Domain", "IPAddress", "URL", "Account", "Username", "CryptoWallet", "Location", "Indicator", "ThreatActor", "Malware"];
const canSearch = (session: SessionInfo | null) => session?.actor?.role === "ANALYST" || session?.actor?.role === "ADMIN";

/** Search the entities found by the caller's jobs; open a card with its relationships and graph. */
export default function EntitiesPanel({ openId, onOpened }: { openId: number | null; onOpened: () => void }) {
  const { t } = useI18n();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [rows, setRows] = useState<EntityRow[] | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [showGraph, setShowGraph] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setSession(await loadSession());
    } catch {
      setError("session");
    }
  }, []);

  const open = useCallback(async (id: number) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/entities/${id}`);
      if (!res.ok) {
        setError(`${res.status}: ${(await res.json().catch(() => ({}))).error ?? "error"}`);
        return;
      }
      setCard((await res.json()) as Card);
      setShowGraph(false);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0);
    return () => clearTimeout(timer);
  }, [reload]);

  useEffect(() => {
    if (openId === null || !canSearch(session)) return;
    const timer = setTimeout(() => {
      void open(openId);
      onOpened();
    }, 0);
    return () => clearTimeout(timer);
  }, [openId, session, open, onOpened]);

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (type) params.set("type", type);
      const res = await apiFetch(`/api/entities?${params}`);
      if (!res.ok) {
        setError(`${res.status}: ${(await res.json().catch(() => ({}))).error ?? "error"}`);
        return;
      }
      setRows((await res.json()) as EntityRow[]);
      setCard(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "40px", overflowY: "auto" }}>
      <h2 style={{ ...mono, color: "var(--text-accent)", fontSize: "16px", marginTop: 0 }}>{t("entities.title")}</h2>
      {session && <AuthBar session={session} onChange={() => void reload()} />}
      {session && !canSearch(session) && <p style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("entities.signInNote")}</p>}

      {canSearch(session) && (
        <>
          <form onSubmit={search} style={{ ...boxStyle, flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("entities.searchPlaceholder")}
              aria-label={t("entities.searchPlaceholder")}
              maxLength={200}
              style={{ ...inputStyle, flex: "1 1 320px" }}
            />
            <select value={type} onChange={(e) => setType(e.target.value)} style={inputStyle} aria-label={t("entities.allTypes")}>
              <option value="">{t("entities.allTypes")}</option>
              {TYPES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <button type="submit" disabled={busy} style={buttonStyle}>
              {t("entities.search")}
            </button>
          </form>
          <p style={{ ...mono, fontSize: "11px", color: "var(--text-secondary)", margin: "0 0 12px" }}>{t("entities.logged")}</p>
          {error && <p style={{ ...mono, fontSize: "12px", color: "#ff5555" }}>{error}</p>}
          {busy && <p style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("entities.loading")}</p>}

          {card ? (
            <EntityCard card={card} showGraph={showGraph} setShowGraph={setShowGraph} onOpen={open} onBack={() => setCard(null)} />
          ) : (
            rows && (
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {rows.length === 0 && <div style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("entities.noResults")}</div>}
                {rows.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => void open(row.id)}
                    style={{ ...mono, textAlign: "left", fontSize: "12px", background: "var(--bg-panel)", border: "1px solid var(--border-primary)", color: "var(--text-primary)", padding: "8px", cursor: "pointer" }}
                  >
                    <span style={{ color: "var(--text-accent)" }}>[{row.type}]</span> {row.value}{" "}
                    <span style={{ color: "var(--text-secondary)" }}>
                      · {t("entities.observations").replace(" //", "").toLowerCase()} {row.observations} · {t("entities.confidence")} {row.confidence}
                    </span>
                  </button>
                ))}
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}

function EntityCard({
  card,
  showGraph,
  setShowGraph,
  onOpen,
  onBack,
}: {
  card: Card;
  showGraph: boolean;
  setShowGraph: (value: boolean) => void;
  onOpen: (id: number) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const { entity } = card;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" onClick={onBack} style={{ ...buttonStyle, padding: "3px 8px" }}>
          {t("entities.back")}
        </button>
        <span style={{ ...mono, color: "var(--text-accent)" }}>[{entity.type}]</span>
        <span style={{ ...mono, color: "var(--text-primary)", wordBreak: "break-all" }}>{entity.value}</span>
        <span style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>
          {t("entities.confidence")} {entity.confidence} · #{entity.id}
        </span>
        <button type="button" onClick={() => setShowGraph(!showGraph)} style={{ ...buttonStyle, padding: "3px 8px" }}>
          {showGraph ? t("entities.hideGraph") : t("entities.graph")}
        </button>
      </div>

      {showGraph && <EntityGraph entityId={entity.id} onOpen={onOpen} />}

      <div style={boxStyle}>
        <div style={{ ...mono, color: "var(--text-accent)", fontSize: "14px" }}>{t("entities.relationships")}</div>
        {card.relationships.length === 0 && <div style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("entities.noRelationships")}</div>}
        {card.relationships.map((r) => (
          <div key={`${r.direction}${r.id}`} style={{ ...mono, fontSize: "12px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ color: "var(--text-secondary)" }}>{r.direction === "out" ? "→" : "←"}</span>
            <span style={{ color: "#e2b714" }}>{r.type}</span>
            <button type="button" onClick={() => onOpen(r.other.id)} style={{ ...buttonStyle, padding: "2px 6px", fontSize: "11px" }}>
              [{r.other.type}] {r.other.value.length > 80 ? `${r.other.value.slice(0, 79)}…` : r.other.value}
            </button>
            <span style={{ color: "var(--text-secondary)" }}>
              {t("entities.confidence")} {r.confidence}
              {r.jobId !== null && ` · ${t("entities.job")} #${r.jobId}`}
            </span>
          </div>
        ))}
      </div>

      <div style={boxStyle}>
        <div style={{ ...mono, color: "var(--text-accent)", fontSize: "14px" }}>{t("entities.observations")}</div>
        {card.observations.length === 0 && <div style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("entities.noObservations")}</div>}
        {card.observations.map((o) => (
          <details key={o.id} style={{ ...mono, fontSize: "12px", color: "var(--text-primary)" }}>
            <summary style={{ cursor: "pointer" }}>
              {new Date(o.timestamp).toLocaleString()} · {t("entities.source")} {o.source ?? "?"}
              {o.jobId !== null && ` · ${t("entities.job")} #${o.jobId}`}
            </summary>
            <pre style={{ ...mono, fontSize: "11px", whiteSpace: "pre-wrap", wordBreak: "break-all", maxHeight: "260px", overflow: "auto" }}>
              {JSON.stringify(o.payload, null, 2)}
            </pre>
          </details>
        ))}
      </div>
    </div>
  );
}
