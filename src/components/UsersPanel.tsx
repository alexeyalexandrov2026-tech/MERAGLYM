"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18nContext";
import { authHeaders, type Me } from "@/lib/clientAuth";
import { ROLES, type Role } from "@/lib/roles";
import { buttonStyle, errorColor, inputStyle, mono, noteStyle, panelStyle } from "./panelStyles";

type UserRow = {
  id: string;
  email: string;
  role: Role;
  isActive: boolean;
  lastSeenAt: string | null;
  _count?: { cases: number; jobs: number };
};

/** User management for admins: role and enabled/disabled, via /api/admin/users. */
export default function UsersPanel({ me }: { me: Me | null }) {
  const { t } = useI18n();
  const mode = me?.mode;
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store", headers: authHeaders(mode) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setUsers(data as UserRow[]);
      else setError(`${res.status}: ${data.error ?? "error"}`);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const update = async (id: string, change: { role?: Role; isActive?: boolean }) => {
    setError(null);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "content-type": "application/json", ...authHeaders(mode) },
      body: JSON.stringify({ id, ...change }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(`${res.status}: ${data.error ?? "error"}`);
    }
    void load();
  };

  return (
    <div style={panelStyle}>
      <p style={noteStyle}>{t("usersPanel.note")}</p>
      <h2 style={{ ...mono, color: "var(--text-accent)", fontSize: "16px", marginBottom: "16px" }}>
        {t("usersPanel.title")} {users.length}
      </h2>
      {error && <div style={{ ...mono, fontSize: "12px", color: errorColor, marginBottom: "12px" }}>{error}</div>}
      {loading && users.length === 0 && <div style={{ ...mono, color: "var(--text-secondary)" }}>{t("usersPanel.loading")}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {users.map((u) => (
          <div
            key={u.id}
            style={{
              ...mono,
              fontSize: "12px",
              display: "flex",
              gap: "16px",
              alignItems: "center",
              flexWrap: "wrap",
              padding: "10px 14px",
              background: "var(--bg-panel)",
              border: "1px solid var(--border-primary)",
              opacity: u.isActive ? 1 : 0.6,
            }}
          >
            <span style={{ color: "var(--text-primary)", minWidth: "240px" }}>{u.email}</span>
            <select
              value={u.role}
              onChange={(e) => void update(u.id, { role: e.target.value as Role })}
              aria-label={`role ${u.email}`}
              disabled={u.id === me?.user?.id}
              style={inputStyle}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <span style={{ color: u.isActive ? "var(--text-accent)" : errorColor }}>
              [{u.isActive ? t("usersPanel.active") : t("usersPanel.disabled")}]
            </span>
            {u.id !== me?.user?.id && (
              <button onClick={() => void update(u.id, { isActive: !u.isActive })} style={{ ...buttonStyle, padding: "3px 8px" }}>
                {u.isActive ? t("usersPanel.disable") : t("usersPanel.enable")}
              </button>
            )}
            {u._count && (
              <span style={{ color: "var(--text-secondary)" }}>
                {t("casesPanel.title")} {u._count.cases} · {t("casesPanel.jobs")} {u._count.jobs}
              </span>
            )}
            {u.lastSeenAt && (
              <span style={{ color: "var(--text-secondary)" }}>
                {t("usersPanel.lastSeen")} {new Date(u.lastSeenAt).toLocaleString()}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
