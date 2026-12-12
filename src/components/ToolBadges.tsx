import React from "react";
import type { Node } from "@prisma/client";
import { useI18n } from "@/lib/i18nContext";

type BadgeNode = Pick<
  Node,
  | "status"
  | "pricing"
  | "opsec"
  | "registration"
  | "localInstall"
  | "googleDork"
  | "editUrl"
  | "api"
  | "invitationOnly"
  | "deprecated"
>;

type Tone = "ok" | "warn" | "bad" | "info";

const TONE_COLOR: Record<Tone, string> = {
  ok: "var(--text-accent)",
  warn: "var(--accent-warning)",
  bad: "var(--accent-warning)",
  info: "var(--text-secondary)",
};

/** Normalise the free-form pricing values of the tree to a badge key. */
function pricingKey(pricing: string | null): "free" | "freemium" | "paid" | null {
  if (pricing === "free") return "free";
  if (pricing === "freemium" || pricing === "free/freemium") return "freemium";
  if (pricing === "paid") return "paid";
  return null;
}

/** The plain-language badges for a tool, in display order. */
export function useToolBadges(node: BadgeNode): { key: string; label: string; hint: string; tone: Tone }[] {
  const { t } = useI18n();
  const out: { key: string; label: string; hint: string; tone: Tone }[] = [];
  const add = (key: string, tone: Tone) =>
    out.push({ key, label: t(`badges.${key}`), hint: t(`badges.${key}Hint`), tone });

  const status = node.status?.toLowerCase();
  if (status === "live") add("live", "ok");
  else if (status === "degraded") add("degraded", "warn");
  else if (status === "down") add("down", "bad");
  else if (status === "defunct") add("defunct", "bad");

  const price = pricingKey(node.pricing);
  if (price) add(price, price === "paid" ? "warn" : "ok");

  const opsec = node.opsec?.toLowerCase();
  if (opsec === "passive") add("passive", "info");
  else if (opsec === "active") add("active", "warn");

  if (node.registration) add("registration", "info");
  if (node.localInstall) add("localInstall", "info");
  if (node.googleDork) add("googleDork", "info");
  if (node.editUrl) add("editUrl", "info");
  if (node.api) add("api", "info");
  if (node.invitationOnly) add("invitationOnly", "warn");
  if (node.deprecated) add("deprecated", "bad");
  return out;
}

/** Small mono badges; hovering one shows what it means. */
export default function ToolBadges({ node }: { node: BadgeNode }) {
  const badges = useToolBadges(node);
  if (badges.length === 0) return null;
  return (
    <div className="tool-badges">
      {badges.map((b) => (
        <span key={b.key} title={b.hint} className="tool-badge" style={{ color: TONE_COLOR[b.tone], borderColor: TONE_COLOR[b.tone] }}>
          {b.label}
        </span>
      ))}
    </div>
  );
}
