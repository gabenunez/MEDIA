"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Users } from "lucide-react";
import { WATCH_PARTY_ID_PATTERN } from "@media-app/shared";
import { Button } from "@/components/ui/button";
import { useIsClient } from "@/lib/use-browser-pathname";
import { useTvMode } from "@/lib/tv-mode";
import { routes } from "@/lib/routes";
import { type TimedWatchParty, watchPartyApi, WatchPartyError } from "@/lib/watch-party";
import { WatchDesktopClient } from "../../client";

export function WatchPartyJoin({ id }: { id: string }) {
  const isClient = useIsClient();
  const tv = useTvMode();
  const valid = WATCH_PARTY_ID_PATTERN.test(id);
  const [room, setRoom] = useState<TimedWatchParty | null>(null);
  const [joined, setJoined] = useState(false);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!valid || tv || !isClient) return;
    let disposed = false;
    void watchPartyApi.read(id).then((data) => {
      if (!disposed) setRoom(data);
    }).catch((error) => {
      if (!disposed) setMessage(error instanceof WatchPartyError && error.unavailable
        ? "This watch party has ended or is unavailable to your profile."
        : "Could not reach the watch party. Check your connection and try again.");
    });
    return () => { disposed = true; };
  }, [attempt, id, isClient, tv, valid]);

  if (joined && room && !tv) return <WatchDesktopClient guest={room} />;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-auto bg-black p-5 text-white">
      <section aria-labelledby="watch-party-title" className="w-full max-w-md rounded-2xl border border-white/15 bg-zinc-950 p-6 sm:p-8">
        <Users className="mb-4 h-8 w-8 text-primary" aria-hidden="true" />
        <h1 id="watch-party-title" className="text-2xl font-semibold">Join watch party</h1>
        {room && !tv && <p className="mt-2 break-words text-lg text-white">{room.snapshot.title}</p>}
        <p role="status" className="mt-3 text-sm leading-relaxed text-zinc-300">
          {tv ? "Open this link in a web browser to join the party."
            : !valid ? "This watch party link is invalid."
            : message || (room ? "The host controls playback. Your browser plays the video from this MEDIA! server."
              : "Checking the invite…")}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {room && !tv && <Button onClick={() => setJoined(true)}>Join party</Button>}
          {message && !tv && (
            <Button onClick={() => { setMessage(""); setAttempt((count) => count + 1); }}>Try again</Button>
          )}
          <Button variant="outline" asChild><Link href={routes.home()}>Back home</Link></Button>
        </div>
      </section>
    </div>
  );
}
