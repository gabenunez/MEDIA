"use client";

import { useCallback, useEffect, useState } from "react";
import { Cast, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WatchControlHint } from "@/components/watch-control-hint";
import { cn } from "@/lib/utils";
import {
  castMedia,
  formatCastError,
  getCastButtonState,
  getCastContextHint,
  isCastBrowser,
  isCastSupported,
  loadCastFramework,
  subscribeToCastState,
} from "@/lib/cast";

interface CastButtonProps {
  disabled?: boolean;
  className?: string;
  onCast: () => Promise<{
    contentUrl: string;
    contentType: string;
    title: string;
    durationSeconds?: number | null;
    posterUrl?: string | null;
    subtitleUrl?: string | null;
    subtitleLanguage?: string;
    startTime?: number;
  }>;
}

export function CastButton({ disabled, className, onCast }: CastButtonProps) {
  const [available, setAvailable] = useState(false);
  const [castState, setCastState] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isCastBrowser()) return;

    setAvailable(true);

    if (!isCastSupported()) return;

    let unsubscribe: (() => void) | undefined;

    loadCastFramework()
      .then(() => {
        unsubscribe = subscribeToCastState(setCastState);
      })
      .catch((err) => {
        setError(formatCastError(err).message);
      });

    return () => {
      unsubscribe?.();
    };
  }, []);

  const handleCast = useCallback(async () => {
    setError(null);

    const contextHint = getCastContextHint();
    if (contextHint) {
      setError(contextHint);
      return;
    }

    setLoading(true);
    try {
      const media = await onCast();
      await castMedia(media);
    } catch (err) {
      setError(formatCastError(err).message);
    } finally {
      setLoading(false);
    }
  }, [onCast]);

  if (!available) return null;

  const contextHint = getCastContextHint();
  const { connected, connecting, noDevices, discovering } =
    getCastButtonState(castState);
  const label =
    contextHint ??
    (connected
      ? "Cast to connected device"
      : connecting
        ? "Connecting to Chromecast"
        : discovering
          ? "Checking for Chromecast devices"
          : noDevices
            ? "No Chromecast devices found"
            : "Cast to Chromecast");

  return (
    <div
      className={cn(
        "relative",
        // Phones hide unavailable/discovering Cast controls so the compact
        // utility row stays uncluttered. Desktop retains the status label.
        (discovering || noDevices) && "hidden sm:block",
      )}
    >
      <WatchControlHint label={label}>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || loading || connecting || discovering || noDevices}
          onClick={handleCast}
          aria-label={label}
          className={className}
        >
          {(loading || connecting) ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Cast className={`h-4 w-4 ${connected ? "text-primary" : ""}`} />
          )}
        </Button>
      </WatchControlHint>
      {error && (
        <div className="media-popover absolute bottom-full right-0 mb-2 w-64 p-3 text-xs text-red-300">
          {error}
        </div>
      )}
    </div>
  );
}
