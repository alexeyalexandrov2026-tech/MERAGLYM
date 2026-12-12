"use client";

import Link from "next/link";
import React, { useState } from "react";
import type { CategorySummary } from "@/lib/catalog";
import { useI18n } from "@/lib/i18nContext";
import { formatNumber, toolCount } from "@/lib/i18n";
import InstallApp from "@/components/InstallApp";
import { categoryBlurb, categoryIcon, sortByCuratedOrder } from "@/lib/categoryInfo";

interface HomeViewProps {
  categories: CategorySummary[];
  stats: { tools: number; categories: number; free: number; live: number };
  onOpenCategory: (category: CategorySummary) => void;
  onSearch: (query: string) => void;
}

export default function HomeView({ categories, stats, onOpenCategory, onSearch }: HomeViewProps) {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState("");
  const examples = t("home.exampleQueries").split("|");
  const submit = (q: string) => {
    if (q.trim()) onSearch(q.trim());
  };

  return (
    <div className="home-view">
      <div className="home-tagline">{t("home.tagline")}</div>
      <h1 className="home-title">{t("home.title")}</h1>
      <p className="home-intro">{t("home.intro").replace("{tools}", formatNumber(stats.tools, locale))}</p>

      <div className="home-stats">
        {[
          [stats.tools, t("home.statTools")],
          [stats.categories, t("home.statCategories")],
          [stats.free, t("home.statFree")],
          [stats.live, t("home.statLive")],
        ].map(([value, label]) => (
          <div key={label as string} className="gotham-panel home-stat">
            <div className="home-stat-value">{formatNumber(value as number, locale)}</div>
            <div className="home-stat-label">{label}</div>
          </div>
        ))}
      </div>

      <form
        className="home-search"
        onSubmit={(e) => {
          e.preventDefault();
          submit(query);
        }}
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("home.searchPlaceholder")}
          aria-label={t("home.searchPlaceholder")}
        />
        <button type="submit">{t("home.searchButton")}</button>
      </form>
      <div className="home-examples">
        <span>{t("home.examples")}</span>
        {examples.map((ex) => (
          <button key={ex} type="button" onClick={() => submit(ex)}>
            {ex}
          </button>
        ))}
      </div>

      <InstallApp />

      <h2 className="home-section-title">{t("home.haveTitle")}</h2>
      <p className="home-hint">{t("home.haveHint")}</p>
      <div className="home-categories">
        {sortByCuratedOrder(categories).map((c) => (
          <button key={c.id} type="button" className="gotham-panel home-category" onClick={() => onOpenCategory(c)}>
            <span className="home-category-icon" aria-hidden>
              {categoryIcon(c.key)}
            </span>
            <span className="home-category-body">
              <span className="home-category-name">{c.name}</span>
              {categoryBlurb(c.key, locale) && <span className="home-category-blurb">{categoryBlurb(c.key, locale)}</span>}
              <span className="home-category-count">{toolCount(c.tools, locale)}</span>
            </span>
          </button>
        ))}
      </div>

      <h2 className="home-section-title">{t("home.howTitle")}</h2>
      <div className="home-steps">
        {[1, 2, 3].map((i) => (
          <div key={i} className="gotham-panel home-step">
            <div className="home-step-title">{t(`home.step${i}Title`)}</div>
            <div>{t(`home.step${i}`)}</div>
          </div>
        ))}
      </div>

      <h2 className="home-section-title">{t("home.legendTitle")}</h2>
      <ul className="home-legend">
        {["legendR", "legendT", "legendD", "legendM", "legendStatus", "legendOpsec"].map((k) => (
          <li key={k}>{t(`home.${k}`)}</li>
        ))}
      </ul>

      <div className="home-legal">
        <strong>{t("home.legalTitle")}:</strong> {t("home.legal")}
      </div>

      <footer className="home-footer">
        <div>{t("home.copyright")}</div>
        <div>
          <Link href="/privacy">{t("home.privacy")}</Link>
        </div>
        <div>
          {t("home.credit")}{" "}
          <a href="https://github.com/lockfale/OSINT-Framework" target="_blank" rel="noopener noreferrer">
            github.com/lockfale/OSINT-Framework
          </a>
        </div>
      </footer>
    </div>
  );
}
