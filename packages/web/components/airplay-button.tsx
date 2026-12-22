"use client";

import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { Airplay } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WatchControlHint } from "@/components/watch-control-hint";
import {
  isAirPlayActive,
  isAirPlaySupported,
  showAirPlayPicker,
} from "@/lib/airplay";

interface AirPlayButtonProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  slot: string;
  disabled?: boolean;
  className?: string;
}

export function AirPlayButton({
  videoRef,
  slot,
  disabled,
  className,
}: AirPlayButtonProps) {
  const [supported, setSupported] = useState(false);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!isAirPlaySupported(video)) {
      setSupported(false);
      setActive(false);
      return;
    }

    setSupported(true);
    const update = () => setActive(isAirPlayActive(video));
    video.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", update);
    update();
    return () => {
      video.removeEventListener("webkitcurrentplaybacktargetiswirelesschanged", update);
    };
  }, [slot, videoRef]);

  if (!supported) return null;

  const label = active ? "AirPlay connected" : "AirPlay";

  return (
    <div className="relative">
      <WatchControlHint label={label}>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => {
            setError(null);
            if (!showAirPlayPicker(videoRef.current)) {
              setError("AirPlay is not available for this video.");
            }
          }}
          aria-label={label}
          className={className}
        >
          <Airplay className={`h-4 w-4 ${active ? "text-primary" : ""}`} />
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
