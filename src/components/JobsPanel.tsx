"use client";

import React, { useState, useEffect, useCallback } from "react";
import type { Job } from "@prisma/client";
import { useI18n } from "@/lib/i18nContext";
import { JOB_ADAPTERS, findAdapter } from "@/lib/jobAdapters";
import { authHeaders, storeToken, storedToken, type Me } from "@/lib/clientAuth";
import { hasRole } from "@/lib/roles";
import type { CaseRow } from "./CasesPanel";
import { buttonStyle, inputStyle, mono } from "./panelStyles";

type JobRow = Omit<Job, "payload" | "result"> & {
  payload: unknown;
  result: unknown;
  case?: { id: number; title: string; status: string } | null;
};

type JobsResponse = JobRow[] | { redacted: true; counts: Record<string, number> };

/** Russian wording of the worker-host requirements listed in jobAdapters.ts. */
const REQUIRES_RU: Record<string, string> = {
  "RU IP / RU_PROXY_URL": "российский IP / RU_PROXY_URL",
  "GHunt session": "сессия GHunt",
  "ETH: ETHERSCAN_API_KEY": "ETH: ETHERSCAN_API_KEY",
  "public IPs disabled by default": "публичные IP по умолчанию отключены",
  "OPENCTI_URL + OPENCTI_TOKEN": "OPENCTI_URL + OPENCTI_TOKEN",
};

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

/**
 * Queue OSINT jobs and read their results. In AUTH_MODE=supabase the job is
 * filed under one of the user's open cases; in AUTH_MODE=token (Docker,
 * desktop) the admin token is typed here and the case is optional.
 */
export default function JobsPanel({ me, onAuthChange }: { me: Me | null; onAuthChange?: () => void }) {
  const { t, locale } = useI18n();
  const mode = me?.mode;
  const tokenMode = mode === "token";
  const canQueue = tokenMode || hasRole(me?.user?.role, "ANALYST");
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState("");
  const [tokenInvalid, setTokenInvalid] = useState(false);
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [caseId, setCaseId] = useState<string>("");
  const [adapterId, setAdapterId] = useState<string>(JOB_ADAPTERS[0].id);
  const [target, setTarget] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, unknown[] | string>>({});

  const adapter = findAdapter(adapterId) ?? JOB_ADAPTERS[0];

  const fetchJobs = useCallback(async () => {
    try {
      const headers = authHeaders(mode);
      const res = await fetch("/api/jobs", { headers, cache: "no-store" });
      if (res.ok) {
        const auth = res.headers.get("x-auth");
        setTokenInvalid(Boolean(headers["x-admin-token"]) && (auth === "invalid" || auth === "locked"));
        const data = (await res.json()) as JobsResponse;
        if (Array.isArray(data)) {
          setJobs(data);
          setCounts(null);
        } else {
          setJobs([]);
          setCounts(data.counts);
        }
      }
    } catch (err) {
      console.error("Failed to fetch jobs", err);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  const fetchCases = useCallback(async () => {
    if (!canQueue) return;
    try {
      const res = await fetch("/api/cases?status=OPEN", { headers: authHeaders(mode), cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as CaseRow[];
        setCases(data);
        setCaseId((current) => (current && data.some((c) => String(c.id) === current) ? current : ""));
      } else {
        setCases([]);
      }
    } catch {
      setCases([]);
    }
  }, [canQueue, mode]);

  useEffect(() => {
    // Defer the initial work to a timer callback so state updates never
    // happen synchronously inside the effect body (react-hooks/set-state-in-effect).
    const initial = setTimeout(() => {
      const stored = storedToken();
      if (stored) setToken(stored);
      void fetchJobs();
      void fetchCases();
    }, 0);
    const interval = setInterval(() => {
      void fetchJobs();
    }, 5000); // Poll every 5 seconds
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [fetchJobs, fetchCases]);

  const saveToken = (value: string) => {
    setToken(value);
    storeToken(value);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "content-type": "application/json", ...authHeaders(mode) },
        body: JSON.stringify({ adapter: adapterId, target, ...(caseId ? { caseId: Number(caseId) } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMessage({ ok: true, text: `${t("jobsPanel.queued")} #${data.id}` });
        setTarget("");
        void fetchJobs();
      } else {
        setMessage({ ok: false, text: `${res.status}: ${data.error ?? "error"}` });
      }
    } catch (err) {
      setMessage({ ok: false, text: String(err) });
    } finally {
      setSubmitting(false);
    }
  };

  /** Load one job's observations; the server records the view in the audit log. */
  const toggleResults = async (id: number) => {
    if (expanded === id) {
      setExpanded(null);
      return;
    }
    setExpanded(id);
    if (details[id]) return;
    try {
      const res = await fetch(`/api/jobs/${id}`, { headers: authHeaders(mode), cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      const observations = (data?.result as { observations?: unknown[] } | null)?.observations;
      setDetails((d) => ({ ...d, [id]: res.ok && Array.isArray(observations) ? observations : t("jobsPanel.loadFailed") }));
    } catch {
      setDetails((d) => ({ ...d, [id]: t("jobsPanel.loadFailed") }));
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "COMPLETED": return "var(--text-accent)";
      case "RUNNING": return "#e2b714"; // Yellow/orange
      case "FAILED": return "#ff5555";
      case "RETRY": return "#ffb86c";
      default: return "var(--text-secondary)";
    }
  };

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "40px", overflowY: "auto" }}>
      <p style={{ margin: "0 0 16px", color: "var(--text-secondary)", fontSize: "13px", lineHeight: 1.5, maxWidth: "720px" }}>
        {t("jobsPanel.adminNote")} {tokenMode ? t("jobsPanel.tokenNote") : !canQueue ? t("jobsPanel.signInNote") : null}
      </p>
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
          {tokenMode && (
            <>
              <input
                type="password"
                value={token}
                onChange={(e) => saveToken(e.target.value)}
                onBlur={() => { void fetchCases(); onAuthChange?.(); }}
                placeholder={t("jobsPanel.token")}
                autoComplete="off"
                style={{ ...inputStyle, width: "220px" }}
                aria-label={t("jobsPanel.token")}
                aria-invalid={tokenInvalid}
                title={tokenInvalid ? t("jobsPanel.tokenInvalid") : undefined}
              />
              {tokenInvalid && <span style={{ color: "#ff5555", fontSize: "0.75rem" }}>{t("jobsPanel.tokenInvalid")}</span>}
            </>
          )}
          {canQueue && (
            <select
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              style={{ ...inputStyle, minWidth: "240px" }}
              aria-label={t("jobsPanel.case")}
            >
              <option value="">{tokenMode ? t("jobsPanel.noCase") : t("jobsPanel.pickCase")}</option>
              {cases.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  #{c.id} {c.title}
                </option>
              ))}
            </select>
          )}
          {canQueue && !tokenMode && cases.length === 0 && (
            <span style={{ ...mono, fontSize: "11px", color: "var(--text-secondary)" }}>{t("jobsPanel.noOpenCases")}</span>
          )}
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
          <button
            type="submit"
            disabled={submitting || !target || (tokenMode ? !token : !canQueue || !caseId)}
            style={buttonStyle}
          >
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

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <h2 style={{ fontFamily: "var(--font-mono)", color: "var(--text-accent)", fontSize: "16px" }}>
          {t("jobsPanel.title")} {jobs.length} {t("jobsPanel.recent")}
        </h2>
        <button
          onClick={() => { setLoading(true); fetchJobs(); }}
          style={buttonStyle}
        >
          {t("jobsPanel.refresh")}
        </button>
      </div>

      {counts && (
        <div style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)", marginBottom: "16px", display: "flex", gap: "16px", flexWrap: "wrap" }}>
          <span style={{ color: "var(--text-accent)" }}>{t("jobsPanel.counts")}</span>
          {Object.entries(counts).map(([status, n]) => (
            <span key={status}>{status}: {n}</span>
          ))}
          <span>{t("jobsPanel.redacted")}</span>
        </div>
      )}

      <div style={{ flex: 1 }}>
        {loading && jobs.length === 0 && (
          <div style={{ color: "var(--text-secondary)", fontFamily: "var(--font-mono)" }}>{t("jobsPanel.loading")}</div>
        )}

        {!loading && !counts && jobs.length === 0 && (
          <div style={{ color: "var(--text-secondary)", fontFamily: "var(--font-mono)" }}>{t("jobsPanel.noJobs")}</div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {jobs.map((job) => {
            const adapterName = (job.payload as { adapter_identifier?: string } | null)?.adapter_identifier;
            const targetText = describeTarget(job.payload);
            const summary = resultSummary(job.result);
            const isOpen = expanded === job.id;
            return (
              <div
                key={job.id}
                style={{
                  padding: "16px",
                  background: "var(--bg-panel)",
                  borderLeft: `3px solid ${getStatusColor(job.status)}`,
                  borderTop: "1px solid var(--border-primary)",
                  borderRight: "1px solid var(--border-primary)",
                  borderBottom: "1px solid var(--border-primary)",
                  borderRadius: "2px"
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "12px" }}>
                  <div style={{ display: "flex", gap: "16px", alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontFamily: "var(--font-mono)", fontWeight: "bold", color: "var(--text-primary)" }}>
                      {adapterName ?? job.type}
                    </span>
                    {targetText && (
                      <span style={{ ...mono, fontSize: "12px", color: "var(--text-primary)" }}>{targetText}</span>
                    )}
                    <span style={{ fontSize: "12px", fontFamily: "var(--font-mono)", color: "var(--text-secondary)" }}>
                      {t("jobsPanel.id")} {job.id}
                    </span>
                    {job.case && (
                      <span style={{ ...mono, fontSize: "12px", color: "var(--text-secondary)" }}>
                        {t("jobsPanel.case")}: #{job.case.id} {job.case.title}
                      </span>
                    )}
                  </div>
                  <div style={{
                    color: getStatusColor(job.status),
                    fontFamily: "var(--font-mono)",
                    fontSize: "12px",
                    fontWeight: "bold"
                  }}>
                    [{job.status}]
                  </div>
                </div>

                <div style={{ fontSize: "12px", color: "var(--text-secondary)", fontFamily: "var(--font-mono)", display: "flex", gap: "24px", flexWrap: "wrap" }}>
                  <div>{t("jobsPanel.created")} {new Date(job.createdAt).toLocaleString()}</div>
                  {job.startedAt && <div>{t("jobsPanel.started")} {new Date(job.startedAt).toLocaleString()}</div>}
                  {job.completedAt && <div>{t("jobsPanel.completed")} {new Date(job.completedAt).toLocaleString()}</div>}
                  {job.status === "COMPLETED" && summary.count !== null && (
                    <div>
                      {t("jobsPanel.results")} {summary.count}
                      {summary.total !== null && summary.total !== summary.count && ` ${t("jobsPanel.outOf")} ${summary.total}`}
                    </div>
                  )}
                  {job.status === "COMPLETED" && summary.dropped > 0 && (
                    <div>{t("jobsPanel.dropped")} {summary.dropped}</div>
                  )}
                </div>

                {job.status === "COMPLETED" && summary.truncated && (
                  <div style={{ ...mono, marginTop: "8px", fontSize: "11px", color: "#e2b714" }}>
                    {t("jobsPanel.truncated")}
                  </div>
                )}

                {job.status === "COMPLETED" && (summary.count ?? 0) > 0 && (
                  <div style={{ marginTop: "10px" }}>
                    <button onClick={() => void toggleResults(job.id)} style={{ ...buttonStyle, padding: "3px 8px" }}>
                      {isOpen ? t("jobsPanel.hide") : t("jobsPanel.show")}
                    </button>
                    {isOpen && details[job.id] !== undefined && (
                      <pre style={{
                        ...mono,
                        marginTop: "8px",
                        maxHeight: "360px",
                        overflow: "auto",
                        fontSize: "11px",
                        color: "var(--text-primary)",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-all",
                      }}>
                        {typeof details[job.id] === "string"
                          ? (details[job.id] as string)
                          : JSON.stringify(details[job.id], null, 2)}
                      </pre>
                    )}
                  </div>
                )}

                {job.error && (
                  <div style={{
                    marginTop: "12px",
                    padding: "8px",
                    background: "rgba(255, 85, 85, 0.1)",
                    border: "1px solid rgba(255, 85, 85, 0.3)",
                    color: "#ff5555",
                    fontSize: "12px",
                    fontFamily: "var(--font-mono)",
                    whiteSpace: "pre-wrap"
                  }}>
                    {job.error}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
