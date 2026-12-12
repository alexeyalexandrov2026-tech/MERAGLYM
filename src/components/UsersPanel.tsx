"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18nContext";
import { apiFetch } from "@/lib/clientAuth";
import { boxStyle, buttonStyle, inputStyle } from "./AuthBar";

type UserRow = { id: string; email: string; role: string; disabledAt: string | null; createdAt: string };

const mono: React.CSSProperties = { fontFamily: "var(--font-mono)" };
const ROLES = ["VIEWER", "ANALYST", "ADMIN"];

/** Accounts and their roles (AUTH_MODE=supabase). Shown to admins only. */
export default function UsersPanel() {
  const { t } = useI18n();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/api/admin/users");
    if (res.ok) setUsers(await res.json());
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const change = async (id: string, patch: { role?: string; disabled?: boolean }) => {
    setMessage(null);
    const res = await apiFetch("/api/admin/users", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setMessage(`${res.status}: ${data.error ?? "error"}`);
    }
    void load();
  };

  return (
    <div style={boxStyle}>
      <div style={{ ...mono, color: "var(--text-accent)", fontSize: "14px" }}>{t("access.users")}</div>
      {users.map((u) => (
        <div key={u.id} style={{ ...mono, fontSize: "12px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ color: u.disabledAt ? "var(--text-secondary)" : "var(--text-primary)", minWidth: "220px" }}>{u.email}</span>
          <select
            value={u.role}
            onChange={(e) => void change(u.id, { role: e.target.value })}
            aria-label={`${t("access.role")} ${u.email}`}
            style={inputStyle}
          >
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
          {u.disabledAt && <span style={{ color: "#ff5555" }}>[{t("access.blocked")}]</span>}
          <button
            type="button"
            onClick={() => void change(u.id, { disabled: !u.disabledAt })}
            style={{ ...buttonStyle, padding: "2px 8px", fontSize: "11px" }}
          >
            {u.disabledAt ? t("access.unblock") : t("access.block")}
          </button>
        </div>
      ))}
      {message && <span style={{ ...mono, fontSize: "12px", color: "#ff5555" }}>{message}</span>}
    </div>
  );
}
