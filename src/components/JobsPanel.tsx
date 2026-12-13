"use client";

import React, { useState, useEffect, useCallback } from "react";
import type { Job } from "@prisma/client";
import { useI18n } from "@/lib/i18nContext";
import { JOB_ADAPTERS, findAdapter } from "@/lib/jobAdapters";
import { apiFetch, loadSession, type SessionInfo } from "@/lib/clientAuth";
import AuthBar, { buttonStyle, inputStyle } from "./AuthBar";
import CasesPanel, { type CaseRow } from "./CasesPanel";
import UsersPanel from "./UsersPanel";

type JobRow = Omit<Job, "payload" | "result"> & {
  payload: unknown;
  result: unknown;
  hasResult?: boolean;
};

type JobList = { counts: Record<string, number>; jobs: JobRow[] | null };

/** Russian wording of the worker-host requirements listed in jobAdapters.ts. */
const REQUIRES_RU: Record<string, string> = {
  "RU IP / RU_PROXY_URL": "российский IP / RU_PROXY_URL",
  "GHunt session": "сессия GHunt",
  "ETH: ETHERSCAN_API_KEY": "ETH: ETHERSCAN_API_KEY",
  "public IPs disabled by default": "публичные IP по умолчанию отключены",
  "OPENCTI_URL + OPENCTI_TOKEN": "OPENCTI_URL + OPENCTI_TOKEN",
};

const mono: React.CSSProperties = { fontFamily: "var(--font-mono)" };

function describeTarget(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as { value?: unknown; objects?: unknown[] };
  if (typeof p.value === "string") return p.value;
  if (Array.isArray(p.objects)) return `${p.objects.length} STIX object(s)`;
  return null;
}

interface ResultSummary {
  count: number | null;
  /** How many results the adapter returned before any were cut or dropped (newer jobs only). */
  total: number | null;
  truncated: boolean;
  dropped: number;
  observations: unknown[];
}

function resultSummary(result: unknown): ResultSummary {
  if (!result || typeof result !== "object") {
    return { count: null, total: null, truncated: false, dropped: 0, observations: [] };
  }
  const r = result as { count?: number; total?: number; truncated?: boolean; dropped?: number; observations?: unknown[] };
  const observations = Array.isArray(r.observations) ? r.observations : [];
  return {
    count: typeof r.count === "number" ? r.count : observations.length,
    total: typeof r.total === "number" ? r.total : null,
    truncated: r.truncated === true,
    dropped: typeof r.dropped === "number" ? r.dropped : 0,
    observations,
  };
}


const STATUS_COLORS: Record<string, string> = {
  COMPLETED: "var(--text-accent)",
  RUNNING: "#e2b714",
  FAILED: "#ff5555",
  RETRY: "#ffb86c",
};
const statusColor = (status: string) => STATUS_COLORS[status] ?? "var(--text-secondary)";
const canRun = (session: SessionInfo | null) => session?.actor?.role === "ANALYST" || session?.actor?.role === "ADMIN";

export default function JobsPanel({ onOpenEntity }: { onOpenEntity?: (id: number) => void }) {
  const { t, locale } = useI18n();
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [list, setList] = useState<JobList>({ counts: {}, jobs: null });
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [caseId, setCaseId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [adapterId, setAdapterId] = useState<string>(JOB_ADAPTERS[0].id);
  const [target, setTarget] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  // Results fetched one job at a time (each read is written to the audit log).
  const [results, setResults] = useState<Record<number, unknown>>({});

  const adapter = findAdapter(adapterId) ?? JOB_ADAPTERS[0];
  const openCases = cases.filter((c) => c.status === "OPEN");
  const tokenMode = session?.mode === "token";

  const fetchJobs = useCallback(async () => {
    try {
      const res = await apiFetch("/api/jobs");
      if (res.ok) setList((await res.json()) as JobList);
    } catch (err) {
      console.error("Failed to fetch jobs", err);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchCases = useCallback(async (selectId?: number) => {
    const res = await apiFetch("/api/cases");
    if (!res.ok) {
      setCases([]);
      return;
    }
    const rows = (await res.json()) as CaseRow[];
    setCases(rows);
    setCaseId((current) => {
      if (selectId !== undefined) return selectId;
      const stillOpen = rows.some((c) => c.id === current && c.status === "OPEN");
      return stillOpen ? current : (rows.find((c) => c.status === "OPEN")?.id ?? null);
    });
  }, []);

  const reload = useCallback(async () => {
    try {
      const next = await loadSession();
      setSession(next);
      setResults({});
      if (canRun(next)) await fetchCases();
      else setCases([]);
    } catch (err) {
      console.error("Failed to load the session", err);
    }
    await fetchJobs();
  }, [fetchCases, fetchJobs]);

  useEffect(() => {
    // Defer the initial work to a timer callback so state updates never
    // happen synchronously inside the effect body (react-hooks/set-state-in-effect).
    const initial = setTimeout(() => void reload(), 0);
    const interval = setInterval(() => void fetchJobs(), 5000);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [reload, fetchJobs]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await apiFetch("/api/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ adapter: adapterId, target, ...(caseId !== null ? { caseId } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMessage({ ok: true, text: `${t("jobsPanel.queued")} #${data.id}` });
        setTarget("");
        void fetchJobs();
        void fetchCases(caseId ?? undefined);
      } else {
        setMessage({ ok: false, text: `${res.status}: ${data.error ?? "error"}` });
      }
    } catch (err) {
      setMessage({ ok: false, text: String(err) });
    } finally {
      setSubmitting(false);
    }
  };

  const toggleResult = async (jobId: number) => {
    if (expanded === jobId) {
      setExpanded(null);
      return;
    }
    setExpanded(jobId);
    if (jobId in results) return;
    const res = await apiFetch(`/api/jobs/${jobId}`);
    const data = res.ok ? ((await res.json()) as JobRow) : null;
    setResults((cur) => ({ ...cur, [jobId]: data?.result ?? null }));
  };

  const jobs = list.jobs ?? [];
  const countEntries = Object.entries(list.counts);

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "40px", overflowY: "auto" }}>
      <p style={{ margin: "0 0 16px", color: "var(--text-secondary)", fontSize: "13px", lineHeight: 1.5, maxWidth: "720px" }}>
        {t("jobsPanel.adminNote")}
      </p>

      {session && <AuthBar session={session} onChange={() => void reload()} />}

      {session?.actor?.role === "VIEWER" && (
        <p style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>{t("access.viewerNote")}</p>
      )}

      {canRun(session) && (
        <CasesPanel cases={cases} showOwner={session?.actor?.role === "ADMIN"} onChanged={(id) => void fetchCases(id)} />
      )}

      {session?.mode === "supabase" && session.actor?.role === "ADMIN" && <UsersPanel />}

      {canRun(session) && (
        <form
          onSubmit={submit}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            padding: "16px",
            marginBottom: "24px",
            border: "1px solid var(--border-primary)",
            background: "var(--bg-panel)",
          }}
        >
          <div style={{ ...mono, color: "var(--text-accent)", fontSize: "14px" }}>{t("jobsPanel.newJob")}</div>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={caseId ?? ""}
              onChange={(e) => setCaseId(e.target.value ? Number(e.target.value) : null)}
              style={{ ...inputStyle, minWidth: "240px" }}
              aria-label={t("access.activeCase")}
            >
              <option value="">{tokenMode ? t("access.noCase") : t("access.chooseCase")}</option>
              {openCases.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.id} {c.title}
                </option>
              ))}
            </select>
            <select
              value={adapterId}
              onChange={(e) => setAdapterId(e.target.value)}
              style={{ ...inputStyle, minWidth: "280px" }}
              aria-label={t("jobsPanel.adapter")}
            >
              {JOB_ADAPTERS.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.region}] {a.label}
                </option>
              ))}
            </select>
          </div>
          {adapter.input === "stix" ? (
            <textarea
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={adapter.placeholder}
              rows={4}
              style={{ ...inputStyle, resize: "vertical" }}
              aria-label={t("jobsPanel.target")}
            />
          ) : (
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={adapter.placeholder}
              style={inputStyle}
              aria-label={t("jobsPanel.target")}
            />
          )}
          <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="submit" disabled={submitting || !target || (!tokenMode && caseId === null)} style={buttonStyle}>
              {submitting ? t("jobsPanel.submitting") : t("jobsPanel.submit")}
            </button>
            {adapter.requires && (
              <span style={{ ...mono, fontSize: "11px", color: "var(--text-secondary)" }}>
                {t("jobsPanel.requires")} {locale === "ru" ? REQUIRES_RU[adapter.requires] ?? adapter.requires : adapter.requires}
              </span>
            )}
            {message && (
              <span style={{ ...mono, fontSize: "12px", color: message.ok ? "var(--text-accent)" : "#ff5555" }}>
                {message.text}
              </span>
            )}
          </div>
        </form>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", gap: "12px", flexWrap: "wrap" }}>
        <h2 style={{ fontFamily: "var(--font-mono)", color: "var(--text-accent)", fontSize: "16px" }}>
          {list.jobs ? `${t("jobsPanel.title")} ${jobs.length} ${t("jobsPanel.recent")}` : t("jobsPanel.title")}
        </h2>
        <button
          onClick={() => {
            setLoading(true);
            void reload();
          }}
          style={buttonStyle}
        >
          {t("jobsPanel.refresh")}
        </button>
      </div>

      {countEntries.length > 0 && (
        <div style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)", display: "flex", gap: "16px", flexWrap: "wrap", marginBottom: "16px" }}>
          <span>{t("access.counts")}</span>
          {countEntries.map(([status, count]) => (
            <span key={status} style={{ color: statusColor(status) }}>
              {status} {count}
            </span>
          ))}
        </div>
      )}

      {list.jobs && (
        <div style={{ flex: 1 }}>
          {loading && jobs.length === 0 && (
            <div style={{ color: "var(--text-secondary)", fontFamily: "var(--font-mono)" }}>{t("jobsPanel.loading")}</div>
          )}
          {!loading && jobs.length === 0 && (
            <div style={{ color: "var(--text-secondary)", fontFamily: "var(--font-mono)" }}>{t("jobsPanel.noJobs")}</div>
          )}
          {jobs.length > 0 && (
            <p style={{ ...mono, fontSize: "11px", color: "var(--text-secondary)", margin: "0 0 12px" }}>{t("access.resultLogged")}</p>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {jobs.map((job) => {
              const adapterName = (job.payload as { adapter_identifier?: string } | null)?.adapter_identifier;
              const targetText = describeTarget(job.payload);
              const isOpen = expanded === job.id;
              const loaded = job.id in results;
              const summary = resultSummary(results[job.id]);
              return (
                <div
                  key={job.id}
                  style={{
                    padding: "16px",
                    background: "var(--bg-panel)",
                    borderLeft: `3px solid ${statusColor(job.status)}`,
                    borderTop: "1px solid var(--border-primary)",
                    borderRight: "1px solid var(--border-primary)",
                    borderBottom: "1px solid var(--border-primary)",
                    borderRadius: "2px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "12px" }}>
                    <div style={{ display: "flex", gap: "16px", alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ fontFamily: "var(--font-mono)", fontWeight: "bold", color: "var(--text-primary)" }}>
                        {adapterName ?? job.type}
                      </span>
                      {targetText && <span style={{ ...mono, fontSize: "12px", color: "var(--text-primary)" }}>{targetText}</span>}
                      <span style={{ fontSize: "12px", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                        {t("jobsPanel.id")} {job.id}
                        {job.caseId !== null && ` · ${t("access.activeCase")} #${job.caseId}`}
                      </span>
                    </div>
                    <div style={{ color: statusColor(job.status), fontFamily: "var(--font-mono)", fontSize: "12px", fontWeight: "bold" }}>
                      [{job.status}]
                    </div>
                  </div>

                  <div style={{ fontSize: "12px", color: "var(--text-secondary)", fontFamily: "var(--font-mono)", display: "flex", gap: "24px", flexWrap: "wrap" }}>
                    <div>{t("jobsPanel.created")} {new Date(job.createdAt).toLocaleString()}</div>
                    {job.startedAt && <div>{t("jobsPanel.started")} {new Date(job.startedAt).toLocaleString()}</div>}
                    {job.completedAt && <div>{t("jobsPanel.completed")} {new Date(job.completedAt).toLocaleString()}</div>}
                  </div>

                  {job.hasResult && (
                    <div style={{ marginTop: "10px" }}>
                      <button onClick={() => void toggleResult(job.id)} style={{ ...buttonStyle, padding: "3px 8px" }}>
                        {isOpen ? t("jobsPanel.hide") : t("jobsPanel.show")}
                      </button>
                      {isOpen && !loaded && (
                        <div style={{ ...mono, marginTop: "8px", fontSize: "11px", color: "var(--text-secondary)" }}>{t("access.loadingResult")}</div>
                      )}
                      {isOpen && loaded && (
                        <>
                          <div style={{ ...mono, marginTop: "8px", fontSize: "12px", color: "var(--text-secondary)", display: "flex", gap: "24px", flexWrap: "wrap" }}>
                            {summary.count !== null && (
                              <div>
                                {t("jobsPanel.results")} {summary.count}
                                {summary.total !== null && summary.total !== summary.count && ` ${t("jobsPanel.outOf")} ${summary.total}`}
                              </div>
                            )}
                            {summary.dropped > 0 && <div>{t("jobsPanel.dropped")} {summary.dropped}</div>}
                          </div>
                          {summary.truncated && (
                            <div style={{ ...mono, marginTop: "8px", fontSize: "11px", color: "#e2b714" }}>{t("jobsPanel.truncated")}</div>
                          )}
                          <pre
                            style={{
                              ...mono,
                              marginTop: "8px",
                              maxHeight: "360px",
                              overflow: "auto",
                              fontSize: "11px",
                              color: "var(--text-primary)",
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-all",
                            }}
                          >
                            {JSON.stringify(summary.observations, null, 2)}
                          </pre>
                          {onOpenEntity && (
                            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
                              {summary.observations
                                .map((o) => o as { resolved_entity_id?: unknown; entity_type?: unknown; entity_value?: unknown })
                                .filter((o) => typeof o.resolved_entity_id === "number")
                                .slice(0, 50)
                                .map((o) => (
                                  <button
                                    key={String(o.resolved_entity_id)}
                                    type="button"
                                    onClick={() => onOpenEntity(o.resolved_entity_id as number)}
                                    style={{ ...buttonStyle, padding: "2px 6px", fontSize: "11px" }}
                                  >
                                    {t("entities.openCard")}: [{String(o.entity_type)}] {String(o.entity_value).slice(0, 40)}
                                  </button>
                                ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {job.error && (
                    <div
                      style={{
                        marginTop: "12px",
                        padding: "8px",
                        background: "rgba(255, 85, 85, 0.1)",
                        border: "1px solid rgba(255, 85, 85, 0.3)",
                        color: "#ff5555",
                        fontSize: "12px",
                        fontFamily: "var(--font-mono)",
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {job.error}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
