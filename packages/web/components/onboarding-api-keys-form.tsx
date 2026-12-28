"use client";

import { useEffect, useState } from "react";
import { AudioLines, Captions, ExternalLink, Images, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ProviderKey = "tmdb" | "opensubtitles" | "wyzie" | "fanart";

const providers = [
  {
    key: "tmdb",
    name: "TMDB",
    feature: "Posters and descriptions",
    url: "https://www.themoviedb.org/settings/api",
    icon: Images,
  },
  {
    key: "opensubtitles",
    name: "OpenSubtitles",
    feature: "Online subtitles during playback",
    url: "https://www.opensubtitles.com/en/consumers",
    icon: Captions,
  },
  {
    key: "wyzie",
    name: "Wyzie",
    feature: "More subtitle sources",
    url: "https://store.wyzie.io/redeem",
    icon: Captions,
  },
  {
    key: "fanart",
    name: "fanart.tv",
    feature: "Clear logos, backgrounds, and TV theme music",
    url: "https://fanart.tv/get-an-api-key/",
    icon: AudioLines,
  },
] as const;

export function OnboardingApiKeysForm({
  onContinue,
  onKeySaved,
}: {
  onContinue: () => void;
  onKeySaved?: () => void | Promise<void>;
}) {
  const [keys, setKeys] = useState<Record<ProviderKey, string>>({
    tmdb: "",
    opensubtitles: "",
    wyzie: "",
    fanart: "",
  });
  const [configured, setConfigured] = useState<Record<ProviderKey, boolean>>({
    tmdb: false,
    opensubtitles: false,
    wyzie: false,
    fanart: false,
  });
  const [saving, setSaving] = useState<ProviderKey | null>(null);
  const [messages, setMessages] = useState<Partial<Record<ProviderKey, { text: string; error?: boolean }>>>({});

  useEffect(() => {
    let cancelled = false;
    void api.getSettings()
      .then((settings) => {
        if (cancelled) return;
        setConfigured({
          tmdb: settings.metadata.tmdbConfigured,
          opensubtitles: settings.subtitles.opensubtitlesConfigured,
          wyzie: settings.subtitles.wyzieConfigured,
          fanart: settings.metadata.fanartConfigured,
        });
      })
      .catch(() => {
        // Existing key status is helpful, but the form still works without it.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveKey(key: ProviderKey) {
    const value = keys[key].trim();
    if (!value || saving) return;
    setSaving(key);
    setMessages((current) => ({ ...current, [key]: undefined }));
    try {
      if (key === "tmdb") {
        const result = await api.updateMetadata(value);
        setConfigured((current) => ({ ...current, tmdb: result.tmdbConfigured }));
        const updated = result.metadataRefresh?.updated ?? 0;
        setMessages((current) => ({
          ...current,
          tmdb: { text: updated > 0 ? `Saved. Updated ${updated} title${updated === 1 ? "" : "s"}` : "Saved" },
        }));
      } else if (key === "fanart") {
        const result = await api.updateFanartKey(value);
        setConfigured((current) => ({ ...current, fanart: result.fanartConfigured }));
        setMessages((current) => ({ ...current, fanart: { text: "Saved" } }));
      } else if (key === "opensubtitles") {
        const result = await api.updateOpenSubtitlesKey(value);
        setConfigured((current) => ({
          ...current,
          opensubtitles: result.opensubtitlesConfigured,
          wyzie: result.wyzieConfigured,
        }));
        setMessages((current) => ({ ...current, opensubtitles: { text: "Saved" } }));
      } else {
        const result = await api.updateWyzieKey(value);
        setConfigured((current) => ({
          ...current,
          opensubtitles: result.opensubtitlesConfigured,
          wyzie: result.wyzieConfigured,
        }));
        setMessages((current) => ({ ...current, wyzie: { text: "Saved" } }));
      }
      setKeys((current) => ({ ...current, [key]: "" }));
      await onKeySaved?.();
    } catch (err) {
      setMessages((current) => ({
        ...current,
        [key]: {
          text: err instanceof Error ? err.message : "Failed to verify key",
          error: true,
        },
      }));
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="space-y-2.5">
        {providers.map(({ key, name, feature, url, icon: Icon }) => (
          <div key={key} className="rounded-xl border border-border/70 bg-background/45 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="text-sm font-semibold">{name}</span>
                {configured[key] ? (
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                    Configured
                  </span>
                ) : null}
              </div>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                Get key
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span className="sr-only"> for {name} (opens in a new tab)</span>
              </a>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{feature}</p>
            <div className="mt-2 flex gap-2">
              <Input
                type="password"
                value={keys[key]}
                onChange={(event) => setKeys((current) => ({ ...current, [key]: event.target.value }))}
                placeholder={configured[key] ? "Paste a new key to replace" : "Paste API key"}
                aria-label={`${name} API key`}
                disabled={saving !== null}
                className="h-9 bg-background/55 text-base sm:text-sm"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void saveKey(key)}
                disabled={saving !== null || !keys[key].trim()}
                className="h-9 shrink-0"
              >
                {saving === key ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : "Save"}
              </Button>
            </div>
            {messages[key] ? (
              <p
                role={messages[key]?.error ? "alert" : "status"}
                className={`mt-1 text-xs ${messages[key]?.error ? "text-red-400" : "text-muted-foreground"}`}
              >
                {messages[key]?.text}
              </p>
            ) : null}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="button" onClick={onContinue} disabled={saving !== null}>Continue</Button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Keys are tested before saving. All API keys are optional. You can skip this and change them later in Settings → Connections → API keys.
      </p>
    </div>
  );
}
