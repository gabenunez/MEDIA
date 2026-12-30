"use client";

import { useState } from "react";
import { Check, Copy, Sparkles } from "lucide-react";

export function AgentInstallButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button type="button" className="agent-install-chip" onClick={() => void copy()} aria-label={label}>
      <Sparkles className="agent-install-chip-icon" aria-hidden="true" />
      <span>{copied ? "Copied" : label}</span>
      <span className="agent-install-chip-key" aria-hidden="true">
        {copied ? <Check /> : <Copy />}
      </span>
    </button>
  );
}
