import { randomBytes, timingSafeEqual } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { eq } from "drizzle-orm";
import {
  WATCH_PARTY_HOST_HOLD_MS,
  WATCH_PARTY_ID_PATTERN,
  type WatchPartyHostStatus,
  type WatchPartyPlayback,
  type WatchPartySnapshot,
  type WatchType,
} from "@media-app/shared";
import type { DatabaseInstance } from "../db/index.js";
import { mediaItems } from "../db/schema.js";
import { ProfileService } from "../services/profiles.js";

const MAX_PARTIES = 64;
const MAX_GUESTS_PER_PARTY = 128;
const GUEST_EXPIRY_MS = 30_000;
const HOST_EXPIRY_MS = 120_000;
const MAX_PARTY_AGE_MS = 8 * 60 * 60_000;
const MAX_POSITION_SECONDS = 24 * 60 * 60;
const NOT_FOUND = "This watch party has ended or is unavailable to your profile.";

interface Party {
  id: string;
  hostKey: Buffer;
  hostProfileId: number;
  type: WatchType;
  fileId: number;
  mediaId: number;
  title: string;
  createdAt: number;
  updatedAt: number;
  playback: WatchPartyPlayback;
  guests: Map<string, number>;
}

interface PartyParams {
  id: string;
}

function parsePlayback(value: unknown): WatchPartyPlayback | null {
  const playback = value as Partial<WatchPartyPlayback> | null | undefined;
  if (
    typeof playback?.positionSeconds !== "number" ||
    !Number.isFinite(playback.positionSeconds) ||
    playback.positionSeconds < 0 ||
    playback.positionSeconds > MAX_POSITION_SECONDS ||
    typeof playback.playing !== "boolean"
  ) return null;
  return { positionSeconds: playback.positionSeconds, playing: playback.playing };
}

function snapshot(party: Party, now: number): WatchPartySnapshot {
  const age = now - party.updatedAt;
  const { positionSeconds, playing } = party.playback;
  const hostConnected = age < WATCH_PARTY_HOST_HOLD_MS;
  return {
    id: party.id,
    type: party.type,
    fileId: party.fileId,
    mediaId: party.mediaId,
    title: party.title,
    hostConnected,
    playing: hostConnected && playing,
    positionSeconds: positionSeconds +
      (playing ? Math.min(age, WATCH_PARTY_HOST_HOLD_MS) / 1000 : 0),
  };
}

function pruneGuests(party: Party, now: number): void {
  for (const [id, lastSeen] of party.guests) {
    if (now - lastSeen >= GUEST_EXPIRY_MS) party.guests.delete(id);
  }
}

export async function watchPartyRoutes(app: FastifyInstance, db: DatabaseInstance, dataDir?: string) {
  // Rooms are deliberately temporary and scoped to the serving API process.
  const rooms = new Map<string, Party>();
  const profiles = new ProfileService(db, dataDir);
  const expired = (party: Party, now = performance.now()) =>
    now - party.updatedAt >= HOST_EXPIRY_MS || now - party.createdAt >= MAX_PARTY_AGE_MS;

  function getRoom(id: string): Party | undefined {
    if (!WATCH_PARTY_ID_PATTERN.test(id)) return;
    const party = rooms.get(id);
    if (party && expired(party)) {
      rooms.delete(id);
      return;
    }
    return party;
  }

  async function permittedRoom(
    request: FastifyRequest<{ Params: PartyParams }>,
    reply: FastifyReply,
    hostOnly = false,
  ) {
    reply.header("Cache-Control", "private, no-store");
    const party = getRoom(request.params.id);
    if (party) {
      if (hostOnly) {
        const key = request.headers["x-media-party-host"];
        if (typeof key !== "string" || !WATCH_PARTY_ID_PATTERN.test(key) ||
            !timingSafeEqual(party.hostKey, Buffer.from(key, "hex"))) {
          reply.code(403).send({ error: "Only the host controls playback." });
          return;
        }
      }
      const profile = await profiles.current(request);
      if ((!hostOnly || profile.id === party.hostProfileId) &&
          await profiles.canAccessFile(profile, party.fileId, party.type) &&
          getRoom(party.id) === party) return party;
    }
    reply.code(404).send({ error: NOT_FOUND });
  }

  app.post<{ Body: { type?: unknown; fileId?: unknown; playback?: unknown } }>(
    "/api/watch-parties",
    { bodyLimit: 1024 },
    async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const { type, fileId, playback: input } = request.body ?? {};
      const playback = parsePlayback(input);
      if ((type !== "movie" && type !== "episode") ||
          typeof fileId !== "number" || !Number.isSafeInteger(fileId) || fileId <= 0 ||
          !playback) {
        return reply.code(400).send({ error: "Invalid watch party playback." });
      }

      const profile = await profiles.current(request);
      const mediaId = await profiles.getFileMediaId(fileId, type);
      const media = mediaId == null ? null : await db.query.mediaItems.findFirst({
        columns: { id: true, type: true, title: true, contentRating: true },
        where: eq(mediaItems.id, mediaId),
      });
      if (!media || !(await profiles.isMediaVisible(profile, media))) {
        return reply.code(404).send({ error: "Video unavailable to your profile." });
      }

      const now = performance.now();
      for (const [id, party] of rooms) {
        if (expired(party, now)) rooms.delete(id);
      }
      if (rooms.size >= MAX_PARTIES) {
        return reply.code(429).send({ error: "Too many watch parties are open. Try again later." });
      }
      const id = randomBytes(16).toString("hex");
      const hostKey = randomBytes(16);
      rooms.set(id, {
        id, hostKey, hostProfileId: profile.id, type, fileId, mediaId: media.id,
        title: media.title, createdAt: now, updatedAt: now, playback, guests: new Map(),
      });
      return reply.code(201).send({ id, hostKey: hostKey.toString("hex") });
    },
  );

  app.get<{ Params: PartyParams }>("/api/watch-parties/:id", async (request, reply) => {
    const party = await permittedRoom(request, reply);
    if (party) return snapshot(party, performance.now());
  });

  app.put<{ Params: PartyParams }>("/api/watch-parties/:id/guest", async (request, reply) => {
    const party = await permittedRoom(request, reply);
    if (!party) return;
    const guestId = request.headers["x-media-party-guest"];
    if (typeof guestId !== "string" || !WATCH_PARTY_ID_PATTERN.test(guestId)) {
      return reply.code(400).send({ error: "Invalid watch party guest." });
    }
    const now = performance.now();
    pruneGuests(party, now);
    if (!party.guests.has(guestId) && party.guests.size >= MAX_GUESTS_PER_PARTY) {
      return reply.code(429).send({ error: "This watch party is full." });
    }
    party.guests.set(guestId, now);
    return snapshot(party, now);
  });

  app.delete<{ Params: PartyParams }>("/api/watch-parties/:id/guest", async (request, reply) => {
    const party = await permittedRoom(request, reply);
    if (!party) return;
    const guestId = request.headers["x-media-party-guest"];
    if (typeof guestId !== "string" || !WATCH_PARTY_ID_PATTERN.test(guestId)) {
      return reply.code(400).send({ error: "Invalid watch party guest." });
    }
    party.guests.delete(guestId);
    return reply.code(204).send();
  });

  app.put<{ Params: PartyParams; Body: WatchPartyPlayback }>(
    "/api/watch-parties/:id",
    { bodyLimit: 1024 },
    async (request, reply) => {
      const party = await permittedRoom(request, reply, true);
      if (!party) return;
      const playback = parsePlayback(request.body);
      if (!playback) return reply.code(400).send({ error: "Invalid watch party playback." });
      party.playback = playback;
      party.updatedAt = performance.now();
      pruneGuests(party, party.updatedAt);
      return { guestCount: party.guests.size } satisfies WatchPartyHostStatus;
    },
  );

  app.delete<{ Params: PartyParams }>("/api/watch-parties/:id", async (request, reply) => {
    const party = await permittedRoom(request, reply, true);
    if (!party) return;
    rooms.delete(party.id);
    return reply.code(204).send();
  });

  return (type: WatchType, fileId: number) => {
    const now = performance.now();
    return [...rooms.values()].some((party) =>
      party.type === type && party.fileId === fileId && !expired(party, now));
  };
}
