import React, { useEffect, useState } from "react";
import type { Node } from "@prisma/client";
import { useI18n } from "@/lib/i18nContext";

type InstallNode = Pick<Node, "instruction" | "command">;

/** How long the copy button says "copied" after a click. */
const COPIED_MS = 1500;

/**
 * A tool's "how to start" block: the instruction steps and the PowerShell
 * command, with a button that copies the command. Renders nothing when the
 * tool has neither.
 */
export default function ToolInstall({ node }: { node: InstallNode }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!node.instruction && !node.command) return null;

  const copy = async () => {
    if (!node.command) return;
    try {
      await navigator.clipboard.writeText(node.command);
      setCopied(true);
    } catch {
      // Clipboard access can be refused (insecure context, permissions); the
      // command stays visible and selectable.
    }
  };

  return (
    <dl className="tool-details">
      {node.instruction && (
        <>
          <dt>{t("nodeView.instruction")}</dt>
          <dd className="tool-instruction">{node.instruction}</dd>
        </>
      )}
      {node.command && (
        <>
          <dt>{t("nodeView.command")}</dt>
          <dd className="tool-command">
            <code>{node.command}</code>
            <button type="button" className="tool-more" onClick={copy}>
              {copied ? t("nodeView.copied") : t("nodeView.copy")}
            </button>
          </dd>
        </>
      )}
    </dl>
  );
}
