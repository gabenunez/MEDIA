"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Copy, Users, X } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { withBasePath } from "@/lib/base-path";
import { routes } from "@/lib/routes";
import type { useWatchPartyHost } from "@/lib/use-watch-party";

export function WatchPartyDialog({
  open, onOpenChange, party, onStart, playerRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  party: ReturnType<typeof useWatchPartyHost>;
  onStart: () => void;
  playerRef: RefObject<HTMLDivElement | null>;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const id = party.host?.id;
  useEffect(() => {
    setCopied(false);
    setCopyFailed(false);
  }, [id, open]);
  const invite = id && typeof window !== "undefined"
    ? new URL(withBasePath(routes.watchParty(id)), window.location.origin).href
    : "";

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopyFailed(true);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={playerRef.current}>
        <Dialog.Overlay className="absolute inset-0 z-40 bg-black/65" />
        <Dialog.Content className="absolute left-1/2 top-1/2 z-[41] w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/15 bg-zinc-950 p-5 text-white shadow-xl sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <Dialog.Title className="flex items-center gap-2 text-xl font-semibold">
              <Users className="h-5 w-5 text-primary" aria-hidden="true" /> Watch party
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button size="icon" variant="ghost" aria-label="Close watch party dialog">
                <X className="h-5 w-5" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="text-sm leading-relaxed text-zinc-300">
            {id
              ? "Share this link with people who can access your MEDIA! server. Your play, pause, and seek controls keep everyone together."
              : "Invite people to watch this video with you in their browsers. The video will pause so you can wait for everyone to join."}
          </Dialog.Description>
          {id && (
            <div className="mt-4 flex flex-wrap gap-2">
              <input
                aria-label="Watch party invite link"
                readOnly
                value={invite}
                onFocus={(event) => event.currentTarget.select()}
                className="min-w-32 flex-1 rounded-lg border border-white/20 bg-black p-2 text-base text-white sm:text-sm"
              />
              <Button onClick={copyInvite}>
                <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" /> {copied ? "Copied" : "Copy link"}
              </Button>
            </div>
          )}
          {copyFailed && <p role="status" className="mt-2 text-sm text-zinc-300">Select and copy the link above.</p>}
          {id && (
            <p role="status" className="mt-3 text-sm text-zinc-300">
              {party.reconnecting ? "Reconnecting to the party…"
                : party.guestCountLabel ? `${party.guestCountLabel} connected` : "Checking who’s connected…"}
            </p>
          )}
          {party.message && <p role="alert" className="mt-3 text-sm text-red-300">{party.message}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {id ? (
              <>
                <Button variant="outline" disabled={party.pending} onClick={() => void party.end()}>End party</Button>
                <Dialog.Close asChild><Button>Back to video</Button></Dialog.Close>
              </>
            ) : (
              <Button disabled={party.pending} onClick={onStart}>{party.pending ? "Starting…" : "Start watch party"}</Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
