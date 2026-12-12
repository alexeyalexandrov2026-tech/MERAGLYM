"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { Node } from "@prisma/client";
import type { Locale } from "@/lib/i18n";
import type { CategorySummary } from "@/lib/catalog";
import Sidebar from "./Sidebar";
import NodeView from "./NodeView";
import Navigation from "./Navigation";
import SearchPanel from "./SearchPanel";
import JobsPanel from "./JobsPanel";
import HomeView from "./HomeView";
import CategoryView from "./CategoryView";
import CasesPanel from "./CasesPanel";
import UsersPanel from "./UsersPanel";
import LoginPanel from "./LoginPanel";
import { useI18n } from "@/lib/i18nContext";
import { fetchMe, type Me } from "@/lib/clientAuth";

interface DashboardProps {
  initialNodes: Node[];
  categories: CategorySummary[];
  stats: { tools: number; categories: number; free: number; live: number };
}

export default function Dashboard({ initialNodes, categories, stats }: DashboardProps) {
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [currentView, setCurrentView] = useState("overview");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const { t, locale, setLocale } = useI18n();
  const [me, setMe] = useState<Me | null>(null);

  const refreshMe = useCallback(() => {
    void fetchMe().then(setMe);
  }, []);
  useEffect(() => {
    const timer = setTimeout(refreshMe, 0);
    return () => clearTimeout(timer);
  }, [refreshMe]);

  const signOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    refreshMe();
    setCurrentView("overview");
  };

  // Look the category up on every render so its name follows a language switch.
  const category = categories.find((c) => c.id === categoryId) ?? null;
  const openCategory = (id: number) => {
    setCategoryId(id);
    setCurrentView("category");
  };

  // The selected tool is a translated copy, so fetch it again in the new
  // language; keep it only if the user has not picked another one meanwhile.
  const changeLocale = (next: Locale) => {
    setLocale(next);
    const node = selectedNode;
    if (!node) return;
    const parent = node.parentId === null ? "null" : String(node.parentId);
    fetch(`/api/nodes?parentId=${parent}&lang=${next}`)
      .then((res) => (res.ok ? res.json() : []))
      .then((siblings: Node[]) => {
        const fresh = siblings.find((n) => n.id === node.id);
        if (fresh) setSelectedNode((cur) => (cur?.id === fresh.id ? fresh : cur));
      })
      .catch(() => {});
  };

  return (
    <div className="dashboard">
      <div className="scanline" />
      <Navigation currentView={currentView === "category" ? "overview" : currentView} onViewChange={setCurrentView} me={me} />

      <div className="language-switch">
        <span>{t("common.language")}:</span>
        <select value={locale} onChange={(e) => changeLocale(e.target.value as Locale)} aria-label={t("common.language")}>
          <option value="en">EN</option>
          <option value="ru">RU</option>
        </select>
        {me?.mode === "supabase" && me.configured && (
          me.user ? (
            <>
              <span title={me.user.email}>{me.user.email} · {me.user.role}</span>
              <button type="button" className="user-button" onClick={() => void signOut()}>{t("auth.signOut")}</button>
            </>
          ) : (
            <button type="button" className="user-button" onClick={() => setCurrentView("login")}>{t("auth.signIn")}</button>
          )
        )}
        {me?.mode === "token" && me.user && <span>{t("auth.tokenMode")}</span>}
      </div>

      {currentView === "osint" && (
        <>
          <Sidebar key={locale} initialNodes={initialNodes} onSelectNode={setSelectedNode} selectedNodeId={selectedNode?.id} />
          <NodeView
            node={selectedNode}
            onShowCategory={categories.some((c) => c.id === selectedNode?.id) ? () => openCategory(selectedNode!.id) : undefined}
          />
        </>
      )}

      {currentView === "overview" && (
        <div className="view-scroll">
          <HomeView
            categories={categories}
            stats={stats}
            onOpenCategory={(c) => openCategory(c.id)}
            onSearch={(q) => {
              setSearchQuery(q);
              setCurrentView("search");
            }}
          />
        </div>
      )}

      {currentView === "category" && category && (
        <div className="view-scroll">
          <CategoryView category={category} onBack={() => setCurrentView("overview")} />
        </div>
      )}

      {currentView === "search" && (
        <SearchPanel initialQuery={searchQuery} />
      )}

      {currentView === "jobs" && (
        <JobsPanel me={me} onAuthChange={refreshMe} />
      )}

      {currentView === "cases" && <CasesPanel me={me} />}

      {currentView === "users" && <UsersPanel me={me} />}

      {currentView === "login" && (
        <LoginPanel
          me={me}
          onSignedIn={() => {
            refreshMe();
            setCurrentView("jobs");
          }}
        />
      )}
    </div>
  );
}
