import React from "react";
import { useI18n } from "@/lib/i18nContext";
import type { Me } from "@/lib/clientAuth";
import { hasRole } from "@/lib/roles";

interface NavigationProps {
  currentView: string;
  onViewChange: (view: string) => void;
  me: Me | null;
}

export default function Navigation({ currentView, onViewChange, me }: NavigationProps) {
  const { t } = useI18n();
  const user = me?.user ?? null;
  const analyst = me?.mode === "token" || hasRole(user?.role, "ANALYST");

  const navItems = [
    { id: "overview", label: t("nav.overview") },
    { id: "osint", label: t("nav.osint") },
    { id: "search", label: t("nav.search") },
    { id: "jobs", label: t("nav.jobs") },
    ...(analyst ? [{ id: "cases", label: t("nav.cases") }] : []),
    ...(me?.mode === "supabase" && user?.role === "ADMIN" ? [{ id: "users", label: t("nav.users") }] : []),
  ];

  return (
    <div
      className="gotham-panel nav-bar"
      style={{
        width: "60px",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        borderRight: "1px solid var(--border-highlight)",
        borderTop: "none",
        borderBottom: "none",
        borderLeft: "none",
        paddingTop: "20px",
        gap: "20px",
      }}
    >
      {/* Brand logo / icon */}
      <div
        style={{
          width: "40px",
          height: "40px",
          borderRadius: "4px",
          background: "rgba(100, 255, 218, 0.1)",
          border: "1px solid var(--border-highlight)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--text-accent)",
          fontWeight: "bold",
          fontSize: "12px",
          marginBottom: "20px",
          cursor: "pointer",
        }}
        onClick={() => onViewChange("overview")}
      >
        MX
      </div>

      {navItems.map((item) => {
        const isActive = currentView === item.id;
        return (
          <div
            key={item.id}
            className="nav-item"
            title={item.label}
            onClick={() => onViewChange(item.id)}
            style={{
              width: "40px",
              height: "40px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              borderRadius: "4px",
              background: isActive ? "var(--bg-accent)" : "transparent",
              color: isActive ? "var(--text-primary)" : "var(--text-secondary)",
              border: isActive ? "1px solid var(--border-highlight)" : "1px solid transparent",
              transition: "all 0.2s ease",
            }}
          >
            <span style={{ fontSize: "10px", writingMode: "vertical-rl", transform: "rotate(180deg)", fontFamily: "var(--font-mono)", letterSpacing: "1px" }}>
              {item.label.split(" ")[0]}
            </span>
          </div>
        );
      })}

      {/* Signed-in user: role initial, email and role on hover. */}
      {user && (
        <div
          title={`${user.email} · ${user.role}`}
          aria-label={`${user.email} · ${user.role}`}
          style={{
            marginTop: "auto",
            marginBottom: "16px",
            width: "40px",
            height: "40px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: "50%",
            border: "1px solid var(--border-highlight)",
            color: "var(--text-accent)",
            fontFamily: "var(--font-mono)",
            fontSize: "11px",
          }}
        >
          {user.role.slice(0, 2)}
        </div>
      )}
    </div>
  );
}
