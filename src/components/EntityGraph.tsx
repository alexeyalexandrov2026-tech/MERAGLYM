"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Core, CoseLayoutOptions } from "cytoscape";
import { useI18n } from "@/lib/i18nContext";
import { apiFetch } from "@/lib/clientAuth";
import type { Graph } from "@/lib/entities";
import { buttonStyle, inputStyle } from "./AuthBar";

const mono: React.CSSProperties = { fontFamily: "var(--font-mono)" };
// One colour per entity type the adapters emit; other types share the fallback palette.
const TYPE_COLORS: Record<string, string> = {
  Company: "#64ffda",
  Person: "#ff79c6",
  Location: "#e2b714",
  Email: "#8be9fd",
  Domain: "#bd93f9",
  IPAddress: "#ffb86c",
  URL: "#50fa7b",
  Account: "#f1fa8c",
  Username: "#ff9580",
  CryptoWallet: "#ffd700",
  Indicator: "#ff5555",
  ThreatActor: "#ff4081",
  Malware: "#d500f9",
};
const PALETTE = ["#a0aec0", "#9ae6b4", "#90cdf4", "#fbb6ce"];
const colorFor = (type: string) =>
  TYPE_COLORS[type] ?? PALETTE[[...type].reduce((n, c) => n + c.charCodeAt(0), 0) % PALETTE.length];
const shortLabel = (value: string) => (value.length > 40 ? `${value.slice(0, 39)}…` : value);

function download(name: string, href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
}

/**
 * The neighbourhood of an entity drawn with Cytoscape.js. A click on an entity
 * adds its own neighbours; a double click opens its card.
 */
export default function EntityGraph({ entityId, onOpen }: { entityId: number; onOpen: (id: number) => void }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const [depth, setDepth] = useState<1 | 2>(1);
  const [truncated, setTruncated] = useState(false);
  const [types, setTypes] = useState<string[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const fetchGraph = useCallback(async (id: number, d: number): Promise<Graph | null> => {
    const res = await apiFetch(`/api/entities/${id}/graph?depth=${d}`);
    if (!res.ok) {
      setError(`${res.status}`);
      return null;
    }
    return (await res.json()) as Graph;
  }, []);

  const merge = useCallback((graph: Graph) => {
    const instance = cy.current;
    if (!instance) return;
    instance.batch(() => {
      for (const n of graph.nodes) {
        if (instance.getElementById(`n${n.id}`).empty()) {
          instance.add({ group: "nodes", data: { id: `n${n.id}`, entityId: n.id, type: n.type, label: shortLabel(n.value), color: colorFor(n.type) } });
        }
      }
      for (const e of graph.edges) {
        if (instance.getElementById(`e${e.id}`).empty()) {
          instance.add({ group: "edges", data: { id: `e${e.id}`, source: `n${e.source}`, target: `n${e.target}`, label: e.type } });
        }
      }
    });
    instance.layout({ name: "cose", animate: false, fit: true, padding: 40, idealEdgeLength: () => 140, nodeRepulsion: () => 12000 } satisfies CoseLayoutOptions).run();
    setTypes([...new Set(instance.nodes().map((n) => String(n.data("type"))))].sort());
    if (graph.truncated) setTruncated(true);
  }, []);

  useEffect(() => {
    let disposed = false;
    const timer = setTimeout(async () => {
      const cytoscape = (await import("cytoscape")).default;
      if (disposed || !box.current) return;
      cy.current?.destroy();
      setTruncated(false);
      setError(null);
      setHidden(new Set());
      const instance = cytoscape({
        container: box.current,
        // A small graph would otherwise be blown up to fill the box.
        maxZoom: 1.5,
        minZoom: 0.2,
        style: [
          {
            selector: "node",
            style: {
              "background-color": "data(color)",
              label: "data(label)",
              color: "#ccd6f6",
              "font-size": 9,
              "text-valign": "bottom",
              "text-margin-y": 4,
              width: 18,
              height: 18,
            },
          },
          { selector: `node[entityId = ${entityId}]`, style: { "border-width": 3, "border-color": "#ffffff" } },
          {
            selector: "edge",
            style: {
              width: 1,
              "line-color": "#4a5568",
              "target-arrow-color": "#4a5568",
              "target-arrow-shape": "triangle",
              "curve-style": "bezier",
              label: "data(label)",
              "font-size": 7,
              color: "#8892b0",
              "text-rotation": "autorotate",
              "text-background-color": "#0a0e17",
              "text-background-opacity": 1,
              "text-background-padding": "2px",
            },
          },
        ],
      });
      cy.current = instance;
      instance.on("tap", "node", async (event) => {
        const graph = await fetchGraph(Number(event.target.data("entityId")), 1);
        if (graph) merge(graph);
      });
      instance.on("dbltap", "node", (event) => onOpen(Number(event.target.data("entityId"))));
      const graph = await fetchGraph(entityId, depth);
      if (!disposed && graph) merge(graph);
    }, 0);
    return () => {
      disposed = true;
      clearTimeout(timer);
      cy.current?.destroy();
      cy.current = null;
    };
  }, [entityId, depth, fetchGraph, merge, onOpen]);

  const toggleType = (type: string) => {
    const next = new Set(hidden);
    if (next.has(type)) next.delete(type);
    else next.add(type);
    setHidden(next);
    cy.current?.nodes().forEach((n) => {
      n.style("display", next.has(String(n.data("type"))) ? "none" : "element");
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <div style={{ ...mono, fontSize: "12px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap", color: "var(--text-secondary)" }}>
        <label>
          {t("entities.depth")}{" "}
          <select value={depth} onChange={(e) => setDepth(e.target.value === "2" ? 2 : 1)} style={inputStyle} aria-label={t("entities.depth")}>
            <option value={1}>1</option>
            <option value={2}>2</option>
          </select>
        </label>
        <button type="button" style={{ ...buttonStyle, padding: "3px 8px" }} onClick={() => cy.current && download(`entity-${entityId}.png`, cy.current.png({ full: true, bg: "#0a0e17" }))}>
          {t("entities.exportPng")}
        </button>
        <button
          type="button"
          style={{ ...buttonStyle, padding: "3px 8px" }}
          onClick={() => {
            if (!cy.current) return;
            const blob = new Blob([JSON.stringify(cy.current.json().elements, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            download(`entity-${entityId}-graph.json`, url);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          {t("entities.exportJson")}
        </button>
        {types.length > 1 && <span>{t("entities.showTypes")}</span>}
        {types.length > 1 &&
          types.map((type) => (
            <label key={type} style={{ color: colorFor(type) }}>
              <input type="checkbox" checked={!hidden.has(type)} onChange={() => toggleType(type)} /> {type}
            </label>
          ))}
      </div>
      <div style={{ ...mono, fontSize: "11px", color: "var(--text-secondary)" }}>{t("entities.graphHint")}</div>
      {truncated && <div style={{ ...mono, fontSize: "11px", color: "#e2b714" }}>{t("entities.truncated")}</div>}
      {error && <div style={{ ...mono, fontSize: "11px", color: "#ff5555" }}>{error}</div>}
      <div ref={box} data-testid="entity-graph" style={{ height: "460px", border: "1px solid var(--border-primary)", background: "var(--bg-panel)" }} />
    </div>
  );
}
