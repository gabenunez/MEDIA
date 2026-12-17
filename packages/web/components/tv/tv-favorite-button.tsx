"use client";

import { useState } from "react";
import { Heart } from "lucide-react";
import { api } from "@/lib/api";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import { cn } from "@/lib/utils";

interface TvFavoriteButtonProps {
  mediaId: number;
  initialFavorite?: boolean;
  className?: string;
  compact?: boolean;
}

export function TvFavoriteButton({
  mediaId,
  initialFavorite = false,
  className,
  compact = false,
}: TvFavoriteButtonProps) {
  const [favorite, setFavorite] = useState(initialFavorite);
  const [loading, setLoading] = useState(false);

  const toggle = async () => {
    if (loading) return;

    const next = !favorite;
    setLoading(true);

    try {
      if (next) {
        await api.addFavorite(mediaId);
      } else {
        await api.removeFavorite(mediaId);
      }
      setFavorite(next);
    } catch (err) {
      console.warn("Failed to update favorite", err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <TvFocusButton
      type="button"
      aria-disabled={loading || undefined}
      onClick={() => void toggle()}
      aria-pressed={favorite}
      aria-label="Favorite"
      title={compact ? (favorite ? "Remove from Favorites" : "Add to Favorites") : undefined}
      className={cn(
        "inline-flex items-center gap-2 rounded-lg text-base font-semibold",
        compact ? "justify-center" : "px-4 py-2.5",
        className,
      )}
    >
      <Heart aria-hidden="true" className={cn("h-5 w-5", favorite && "fill-current text-accent")} />
      {compact ? (favorite ? "Saved" : "Favorite") : (favorite ? "Favorited" : "Favorite")}
    </TvFocusButton>
  );
}
