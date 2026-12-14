"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { Node } from "@prisma/client";
import { useI18n } from "@/lib/i18nContext";
import { isWebUrl } from "@/lib/url";
import { isFree } from "@/lib/pricing";
import { isStale } from "@/lib/stale";
import { categoryBlurb, categoryIcon } from "@/lib/categoryInfo";
import ToolBadges from "./ToolBadges";
import ToolInstall from "./ToolInstall";

/** Cards drawn at once in a category; "show more" adds another page. */
const PAGE_SIZE = 100;


interface CategoryViewProps {
  category: { id: number; name: string; key: string };
  onBack: () => void;
}

/** All tools of one top-level category as cards, with sub-category chips and filters. */
export default function CategoryView({ category, onBack }: CategoryViewProps) {
  const { t, locale } = useI18n();
  // Results are kept with the request they answer, so a stale list never shows
  // while another category or language is loading.
  const requestKey = `${category.id}:${locale}`;
  const [loaded, setLoaded] = useState<{ key: string; nodes: Node[] } | null>(null);
  const nodes = loaded && loaded.key === requestKey ? loaded.nodes : null;
  const [sub, setSub] = useState<number | null>(null);
  const [freeOnly, setFreeOnly] = useState(false);
  const [liveOnly, setLiveOnly] = useState(false);
  const [noSignup, setNoSignup] = useState(false);
  const [showStale, setShowStale] = useState(false);
  // A large category is cut at the API's limit, so a chosen sub-category loads
  // its own tools in full.
  const subKey = sub === null ? null : `${sub}:${locale}`;
  const [subLoaded, setSubLoaded] = useState<{ key: string; nodes: Node[] } | null>(null);
  const subNodes = subKey !== null && subLoaded && subLoaded.key === subKey ? subLoaded.nodes : null;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/nodes?ancestorId=${category.id}&lang=${locale}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data: Node[]) => {
        if (!cancelled) setLoaded({ key: requestKey, nodes: data });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key: requestKey, nodes: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [category.id, locale, requestKey]);

  useEffect(() => {
    if (sub === null || subKey === null) return;
    let cancelled = false;
    fetch(`/api/nodes?ancestorId=${sub}&lang=${locale}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data: Node[]) => {
        if (!cancelled) setSubLoaded({ key: subKey, nodes: data });
      })
      .catch(() => {
        if (!cancelled) setSubLoaded({ key: subKey, nodes: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [sub, subKey, locale]);

  const { subFolders, folderName, inSub } = useMemo(() => {
    const list = nodes ?? [];
    const byId = new Map(list.map((n) => [n.id, n]));
    // The direct sub-category of the category that a node lives under.
    const topSub = (n: Node): number | null => {
      let cur: Node | undefined = n;
      while (cur && cur.parentId !== category.id) cur = cur.parentId === null ? undefined : byId.get(cur.parentId);
      return cur && cur.type === "folder" ? cur.id : null;
    };
    return {
      subFolders: list.filter((n) => n.parentId === category.id && n.type === "folder"),
      folderName: (id: number | null) => (id === null ? null : byId.get(id)?.name ?? null),
      inSub: topSub,
    };
  }, [nodes, category.id]);

  const source = sub === null ? nodes : subNodes;
  const tools = (source ?? []).filter((n) => n.type !== "folder");
  const visible = tools.filter(
    (n) =>
      (showStale || !isStale(n)) &&
      (!freeOnly || isFree(n.pricing)) &&
      (!liveOnly || n.status === "live") &&
      (!noSignup || !n.registration),
  );
  // Large categories are drawn PAGE_SIZE cards at a time; a new filter or
  // sub-category starts again from the first page.
  const viewKey = `${requestKey}:${sub}:${freeOnly}:${liveOnly}:${noSignup}:${showStale}`;
  const [page, setPage] = useState<{ key: string; count: number }>({ key: viewKey, count: PAGE_SIZE });
  const shown = page.key === viewKey ? page.count : PAGE_SIZE;

  return (
    <div className="category-view">
      <button type="button" className="category-back" onClick={onBack}>
        {t("categoryView.back")}
      </button>
      <h1 className="category-title">
        <span aria-hidden>{categoryIcon(category.key)}</span> {category.name}
      </h1>
      {categoryBlurb(category.key, locale) && <p className="home-hint">{categoryBlurb(category.key, locale)}</p>}

      {subFolders.length > 0 && (
        <div className="category-chips">
          <button type="button" className={sub === null ? "chip chip-active" : "chip"} onClick={() => setSub(null)}>
            {t("categoryView.all")}
          </button>
          {subFolders.map((f) => (
            <button key={f.id} type="button" className={sub === f.id ? "chip chip-active" : "chip"} onClick={() => setSub(f.id)}>
              {f.name}
            </button>
          ))}
        </div>
      )}

      <div className="category-filters">
        <label>
          <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} /> {t("categoryView.freeOnly")}
        </label>
        <label>
          <input type="checkbox" checked={liveOnly} onChange={(e) => setLiveOnly(e.target.checked)} /> {t("categoryView.liveOnly")}
        </label>
        <label>
          <input type="checkbox" checked={noSignup} onChange={(e) => setNoSignup(e.target.checked)} /> {t("categoryView.noSignup")}
        </label>
        <label>
          <input type="checkbox" checked={showStale} onChange={(e) => setShowStale(e.target.checked)} /> {t("categoryView.showStale")}
        </label>
        {source && (
          <span className="category-count">
            {t("categoryView.showing").replace("{n}", String(visible.length)).replace("{total}", String(tools.length))}
          </span>
        )}
      </div>

      {source === null ? (
        <div className="muted-mono">{t("categoryView.loading")}</div>
      ) : visible.length === 0 ? (
        <div className="muted-mono">{t("categoryView.noTools")}</div>
      ) : (
        <>
          <div className="tool-grid">
            {visible.slice(0, shown).map((n) => (
              <ToolCard key={n.id} node={n} section={sub === null ? folderName(inSub(n)) : null} />
            ))}
          </div>
          {visible.length > shown && (
            <div style={{ display: "flex", justifyContent: "center", marginTop: "20px" }}>
              <button type="button" className="tool-open" onClick={() => setPage({ key: viewKey, count: shown + PAGE_SIZE })}>
                {t("categoryView.showMore").replace("{n}", String(Math.min(PAGE_SIZE, visible.length - shown)))}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ToolCard({ node, section }: { node: Node; section: string | null }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const details: [string, string | null][] = [
    ["nodeView.bestFor", node.bestFor],
    ["nodeView.input", node.input],
    ["nodeView.output", node.output],
    ["nodeView.opsecNote", node.opsecNote],
  ];
  const hasDetails = details.some(([, v]) => v);

  return (
    <div className="gotham-panel tool-card">
      {section && <div className="tool-section">{section}</div>}
      <div className="tool-name">{node.name}</div>
      {node.description && <p className="tool-description">{node.description}</p>}
      <ToolBadges node={node} />
      <ToolInstall node={node} />
      {open && (
        <dl className="tool-details">
          {details
            .filter(([, v]) => v)
            .map(([label, value]) => (
              <React.Fragment key={label}>
                <dt>{t(label)}</dt>
                <dd>{value}</dd>
              </React.Fragment>
            ))}
        </dl>
      )}
      <div className="tool-actions">
        {isWebUrl(node.url) && (
          <a href={node.url} target="_blank" rel="noopener noreferrer" className="tool-open">
            {t("nodeView.initiateUplink")}
          </a>
        )}
        {hasDetails && (
          <button type="button" className="tool-more" onClick={() => setOpen(!open)}>
            {open ? t("categoryView.hide") : t("categoryView.details")}
          </button>
        )}
      </div>
    </div>
  );
}
