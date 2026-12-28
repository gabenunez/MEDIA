"use client";

import { useEffect, useState } from "react";
import { Check, CheckCircle2, Circle, Copy, Loader2, XCircle } from "lucide-react";
import type { UpdateProgress } from "@/lib/api";
import { formatElapsed } from "@/lib/update-utils";
import { cn } from "@/lib/utils";

function useLiveElapsed(startedAt: string | null, fallbackMs: number): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!startedAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);

  if (!startedAt) return fallbackMs;
  const startedMs = Date.parse(startedAt);
  if (!Number.isFinite(startedMs)) return fallbackMs;
  return Math.max(0, now - startedMs);
}

interface UpdateProgressPanelProps {
  progress: UpdateProgress;
  className?: string;
  onDismiss?: () => void;
}

export function UpdateProgressPanel({ progress, className, onDismiss }: UpdateProgressPanelProps) {
  const failed = progress.phase === "failed";
  const elapsedMs = useLiveElapsed(progress.startedAt, progress.elapsedMs);
  const failureReason = failed
    ? (progress.error?.trim() ||
        progress.message.replace(/^Update failed:\s*/i, "").trim() ||
        "The update failed before reporting a reason.")
    : null;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [failureReason]);

  const copyFailure = async () => {
    if (!failureReason || typeof navigator === "undefined") return;
    const payload = [
      "MEDIA! update failed",
      progress.releaseTag ? `Release: ${progress.releaseTag}` : null,
      `Reason:\n${failureReason}`,
    ].filter(Boolean).join("\n\n");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(payload);
      } else {
        const input = document.createElement("textarea");
        input.value = payload;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        input.remove();
      }
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className={cn(
        "rounded-xl px-4 py-4 text-sm",
        failed
          ? "bg-red-400/10"
          : "bg-primary/10",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div
            className={cn(
              "flex items-center gap-2 font-medium",
              failed ? "text-red-300" : "text-primary",
            )}
          >
            {!failed && progress.phase !== "complete" ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            ) : failed ? (
              <XCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            {failed ? "Update failed" : "Update in progress"}
          </div>
          <p className="mt-1 text-muted-foreground">{progress.message}</p>
          {progress.releaseTag ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Installing {progress.releaseTag}
              {progress.startedAt ? ` · running for ${formatElapsed(elapsedMs)}` : ""}
            </p>
          ) : null}
        </div>
      </div>

      {failed && failureReason ? (
        <div className="mt-3 rounded-xl border border-red-400/20 bg-background/55">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-red-300">
              Error reason
            </p>
            <div className="flex items-center gap-1.5">
              {onDismiss ? (
                <button
                  type="button"
                  onClick={onDismiss}
                  className="inline-flex h-9 items-center rounded-lg px-3 sm:h-7 sm:px-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  Dismiss
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void copyFailure()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/[0.055] px-3 sm:h-7 sm:px-2.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copied ? "Copied" : "Copy error"}
              </button>
            </div>
          </div>
          <pre
            data-update-error-reason=""
            className="max-h-56 select-text overflow-auto whitespace-pre-wrap px-3 pb-3 pt-2 font-mono text-[0.68rem] leading-relaxed text-red-100/90"
          >
            {failureReason}
          </pre>
        </div>
      ) : null}

      <ol className="mt-4 space-y-2">
        {progress.steps.map((step) => (
          <li key={step.id} className="flex items-center gap-2 text-sm">
            {step.status === "complete" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />
            ) : step.status === "active" ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
            ) : step.status === "failed" ? (
              <XCircle className="h-4 w-4 shrink-0 text-red-400" />
            ) : (
              <Circle className="h-4 w-4 shrink-0 text-muted-foreground/50" />
            )}
            <span
              className={cn(
                step.status === "active" && "font-medium text-foreground",
                step.status === "complete" && "text-muted-foreground",
                step.status === "pending" && "text-muted-foreground/70",
                step.status === "failed" && "font-medium text-red-300",
              )}
            >
              {step.label}
            </span>
          </li>
        ))}
      </ol>

      {progress.phase === "restarting" ? (
        <p className="mt-4 text-xs text-muted-foreground">
          MEDIA! stays online while traffic switches to the new release. This page refreshes
          automatically when the update finishes.
        </p>
      ) : progress.phase !== "failed" && progress.phase !== "complete" ? (
        <p className="mt-4 text-xs text-muted-foreground">
          Keep this tab open. The current version stays online while the new release is
          prepared and built.
        </p>
      ) : null}

      {progress.logTail.length > 0 ? (
        <div className="mt-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Latest activity
          </p>
          <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-xl bg-background/60 p-3 font-mono text-[0.68rem] leading-relaxed text-muted-foreground">
            {progress.logTail.join("\n")}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
