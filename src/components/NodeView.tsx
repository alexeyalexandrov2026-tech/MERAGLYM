import React from "react";
import type { Node } from "@prisma/client";
import { useI18n } from "@/lib/i18nContext";
import { isWebUrl } from "@/lib/url";
import ToolBadges from "./ToolBadges";
import ToolInstall from "./ToolInstall";

interface NodeViewProps {
  node: Node | null;
  /** Set when the selected node is a top-level category: opens its tool list. */
  onShowCategory?: () => void;
}

/** "WORKING — The site responded at the last check." for a known value, else the raw value. */
function explain(t: (key: string) => string, value: string | null): string | null {
  if (!value) return null;
  let key = value.toLowerCase();
  if (key === "free/freemium") key = "freemium";
  const label = t(`badges.${key}`);
  return label === `badges.${key}` ? value : `${label} — ${t(`badges.${key}Hint`)}`;
}

export default function NodeView({ node, onShowCategory }: NodeViewProps) {
  const { t } = useI18n();
  if (!node) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: "var(--text-muted)", flexDirection: "column" }}>
        <div style={{ fontSize: "48px", marginBottom: "16px", opacity: 0.2 }}>◇</div>
        <div style={{ fontFamily: "var(--font-mono)", fontSize: "14px", letterSpacing: "1px" }}>{t("nodeView.awaitingSelection")}</div>
      </div>
    );
  }

  return (
    <div className="gotham-panel node-view" style={{ margin: "24px", padding: "32px", borderRadius: "8px", flex: 1, display: "flex", flexDirection: "column", animation: "pulseGlow 4s infinite", overflowY: "auto" }}>
      <div style={{ borderBottom: "1px solid var(--border-primary)", paddingBottom: "20px", marginBottom: "20px", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <div style={{ color: "var(--accent-electric)", fontSize: "12px", fontFamily: "var(--font-mono)", marginBottom: "8px", letterSpacing: "2px" }}>
            [ID: {node.id.toString().padStart(4, "0")}] // {node.type === "folder" ? t("searchPanel.typeFolder") : t("searchPanel.typeTool")}
          </div>
          <h1 style={{ color: "var(--text-primary)", fontSize: "28px", letterSpacing: "1px" }}>{node.name}</h1>
          {node.type !== "folder" && (
            <div style={{ marginTop: "12px" }}>
              <ToolBadges node={node} />
            </div>
          )}
        </div>
        {isWebUrl(node.url) && (
          <a
            href={node.url}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              padding: "8px 16px",
              background: "rgba(0, 136, 255, 0.1)",
              border: "1px solid var(--accent-electric)",
              color: "var(--accent-electric)",
              textDecoration: "none",
              fontFamily: "var(--font-mono)",
              fontSize: "12px",
              cursor: "pointer",
              transition: "all 0.2s"
            }}
            onMouseOver={(e) => (e.currentTarget.style.background = "rgba(0, 136, 255, 0.2)")}
            onMouseOut={(e) => (e.currentTarget.style.background = "rgba(0, 136, 255, 0.1)")}
          >
            {t("nodeView.initiateUplink")}
          </a>
        )}
      </div>

      {node.type === "folder" && (
        <div style={{ color: "var(--text-secondary)", lineHeight: 1.6, marginBottom: "20px" }}>
          <p style={{ margin: "0 0 12px" }}>{t("nodeView.folderHint")}</p>
          {onShowCategory && (
            <button type="button" className="tool-open" onClick={onShowCategory}>
              {t("nodeView.showAll")}
            </button>
          )}
        </div>
      )}

      <div className="node-fields">
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <Field label={t("nodeView.description")} value={node.description} />
          <Field label={t("nodeView.status")} value={explain(t, node.status)} />
          <Field label={t("nodeView.bestFor")} value={node.bestFor} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <Field label={t("nodeView.pricing")} value={explain(t, node.pricing)} />
          <Field label={t("nodeView.input")} value={node.input} />
          <Field label={t("nodeView.output")} value={node.output} />
          <Field label={t("nodeView.opsec")} value={explain(t, node.opsec)} isWarning={node.opsec?.toLowerCase() === "active"} />
          <Field label={t("nodeView.opsecNote")} value={node.opsecNote} />
          <Field label={t("nodeView.platform")} value={node.platform} />
        </div>
      </div>

      {node.type !== "folder" && (
        <div style={{ marginTop: "20px" }}>
          <ToolInstall node={node} />
        </div>
      )}
    </div>
  );
}

function Field({ label, value, isWarning }: { label: string; value?: string | null; isWarning?: boolean }) {
  if (!value) return null;
  
  return (
    <div>
      <div style={{ color: "var(--text-secondary)", fontSize: "11px", fontFamily: "var(--font-mono)", marginBottom: "4px" }}>
        {label}
      </div>
      <div style={{ 
        color: isWarning ? "var(--accent-warning)" : "var(--text-primary)", 
        fontSize: "14px",
        lineHeight: "1.5",
        padding: "8px 12px",
        background: "rgba(255,255,255,0.02)",
        borderLeft: `2px solid ${isWarning ? "var(--accent-warning)" : "var(--border-muted)"}`
      }}>
        {value}
      </div>
    </div>
  );
}
