import type React from "react";

/** Inline styles shared by the jobs, cases, users and sign-in panels. */
export const mono: React.CSSProperties = { fontFamily: "var(--font-mono)" };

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

export const panelStyle: React.CSSProperties = {
  flex: 1,
  display: "flex",
  flexDirection: "column",
  padding: "40px",
  overflowY: "auto",
};

export const formStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  padding: "16px",
  marginBottom: "24px",
  border: "1px solid var(--border-primary)",
  background: "var(--bg-panel)",
};

export const noteStyle: React.CSSProperties = {
  margin: "0 0 16px",
  color: "var(--text-secondary)",
  fontSize: "13px",
  lineHeight: 1.5,
  maxWidth: "720px",
};

export const headingStyle: React.CSSProperties = { ...mono, color: "var(--text-accent)", fontSize: "14px" };

export const errorColor = "#ff5555";
