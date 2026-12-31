"use client";

import { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo, type MouseEvent as ReactMouseEvent, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { useWatchRouteParams } from "@/lib/use-route-params";
import { useWebHdArtwork } from "@/lib/use-web-hd-artwork";
import { useIsClient } from "@/lib/use-browser-pathname";
import Link from "next/link";
import type Hls from "hls.js";
import {
  ArrowLeft,
  AudioLines,
  Info,
  ListVideo,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Subtitles,
  Settings2,
  Users,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api, type StreamInfo, type StreamQuality } from "@/lib/api";
import { routes } from "@/lib/routes";
import {
  getVideoSeekableEnd,
  readAbsoluteScrubberBufferedRanges,
  resolveScrubberDurationMs,
  scrubberBufferDisplayWidthPercent,
  isSpuriousHlsEnded,
  resolveSpuriousRecovery,
  type SpuriousRecoveryState,
  SPURIOUS_RECOVERY_PROGRESS_SECONDS,
  resolveWatchSessionQuality,
  getPlaybackRestartSeconds,
  nextStableAbsoluteSeconds,
  getPlaybackAbsoluteSeconds,
  resolvePlaybackStartSeconds,
  resolveHlsSeekAction,
  registerStreamRestartTarget,
  consumeStreamRestartTarget,
  resolvePlaybackStream,
  resolveSavedProgressPositionMs,
  buildPlaybackTitle,
  peekWatchPlaybackTitle,
  findEpisode,
  posterPathForWatchItem,
  previewPathForWatchItem,
  type PlaybackMediaDetail,
} from "@/lib/playback-utils";
import { TvWatchIcon } from "@/components/tv/tv-watch-icon";
import {
  attachQualityHandoffPoller,
  catchUpHlsPlayback,
  destroyHlsInstance,
  loadHls,
  observeWebPlaybackStartup,
  recoverHlsPlaybackAtPlaylistEnd,
  startWebPlayback,
} from "@/lib/playback-engine";
import { notifyWebPlaybackSourceReady } from "@/lib/web-subtitle-attach";
import { usePlaybackVisibility } from "@/lib/use-playback-visibility";
import { usePlaybackActivity } from "@/lib/use-playback-activity";
import { usePlaybackPresence } from "@/lib/use-playback-presence";
import { useMediaSession } from "@/lib/use-media-session";
import { useVideoPlaybackEvents } from "@/lib/use-video-playback-events";
import { useSeekThumbnails } from "@/lib/use-seek-thumbnails";
import { SeekPreviewTooltip } from "@/components/seek-preview-tooltip";
import { WatchControlHint } from "@/components/watch-control-hint";
import { WatchChapterMarkers, WatchChaptersPanel } from "@/components/watch-chapters";
import { activeWatchChapterIndex } from "@/lib/watch-chapters";
import { prefetchWatchExitTarget, warmNextEpisodeArtwork } from "@/lib/prefetch-artwork";
import { useNextEpisodeCountdown } from "@/lib/use-next-episode-countdown";
import { NextEpisodeCountdownOverlay } from "@/components/next-episode-countdown";
import { cn, formatDuration, resolveWatchInitialResumeSeconds } from "@/lib/utils";
import { formatDynamicRangeChromeSuffix } from "@media-app/shared";
import { usePlaybackMarkers } from "@/lib/use-playback-markers";
import { activePlaybackMarker, creditsCountdownStartSeconds, playbackMarkerSkipTargetSeconds, shouldFadeSkipIntroPrompt } from "@/lib/playback-markers";
import { PlaybackMarkerSpans } from "@/components/playback-marker-spans";
import { PlaybackSkipPrompt } from "@/components/playback-skip-prompt";
import {
  audioTrackRole,
  findPreferredLanguageAudioTrack,
  formatAudioTrackDetail,
  formatAudioTrackLanguage,
} from "@/lib/audio-tracks";
import { detectClientCapabilities } from "@/lib/client-capabilities";
import { reportServerUnreachable } from "@/lib/server-connection";
import { Button } from "@/components/ui/button";
import { CastButton } from "@/components/cast-button";
import { AirPlayButton } from "@/components/airplay-button";
import { PlaybackPosterBackdrop } from "@/components/playback-poster-backdrop";
import { PlaybackStartupOverlay } from "@/components/playback-startup-overlay";
import { TvCastButton, type TvCastPayload } from "@/components/tv-cast-button";
import { SubtitleSearchDialog } from "@/components/subtitle-search-dialog";
import { useOptionalProfiles } from "@/components/profile-provider";
import { DesktopSubtitleAppearancePanel } from "@/components/subtitle-style-settings";
import { WebSubtitleCueOverlay } from "@/components/web-subtitle-cue-overlay";
import { SubtitleSyncControls, useSubtitleSync } from "@/components/subtitle-sync-controls";
import { SubtitleLoadNotice } from "@/components/subtitle-load-notice";
import { persistPlaybackQuality } from "@/lib/quality-selection-storage";
import { useSubtitleTracks } from "@/lib/use-subtitle-tracks";
import { resolveWebSubtitlePlaybackSeconds } from "@/lib/subtitle-timeline";
import {
  WATCH_CONTROLS_IDLE_MS,
  qualityLabel,
  resolveFallbackQuality,
  shouldScheduleWatchChromeHide,
  watchMenuOpen,
  formatSubtitleLabel,
  isOnlineSubtitleSource,
} from "@/lib/watch-helpers";
import { FileDetailsDialog } from "@/components/file-details-dialog";
import { VideoDisplayModeButton } from "@/components/video-display-mode-button";
import { useDocumentTitle } from "@/lib/use-document-title";
import { useTvMode } from "@/lib/tv-mode";
import { TvWatchView } from "@/components/tv/views/watch-view";
import { WatchPartyDialog } from "@/components/watch-party-dialog";
import { useWatchPartyGuest, useWatchPartyHost } from "@/lib/use-watch-party";
import { partyPlaybackCorrection, projectedPartyPosition, type TimedWatchParty } from "@/lib/watch-party";
import {
  cycleVideoDisplayMode,
  loadVideoDisplayMode,
  saveVideoDisplayMode,
  videoDisplayModeClass,
  type VideoDisplayMode,
} from "@/lib/video-display-mode";

const VOLUME_STORAGE_KEY = "media:volume";
const PROGRESS_SAVE_MS = 10_000;
// The server allows up to 90 seconds for a cold transcode to produce its first segments.
const HLS_STARTUP_TIMEOUT_MS = 105_000;
const HLS_STARTUP_TIMEOUT_MESSAGE = "This stream took too long to start.";

interface MediaDetail extends PlaybackMediaDetail {}

function loadStoredVolume(): number {
  if (typeof window === "undefined") return 1;
  const stored = localStorage.getItem(VOLUME_STORAGE_KEY);
  if (stored === null) return 1;
  const parsed = parseFloat(stored);
  if (!Number.isFinite(parsed) || parsed <= 0) return 1;
  return Math.min(1, parsed);
}

export function WatchClient() {
  const isTvMode = useTvMode();
  if (isTvMode) return <TvWatchView />;
  return <WatchDesktopClient />;
}

export function WatchDesktopClient({ guest }: { guest?: TimedWatchParty } = {}) {
  const isClient = useIsClient();
  const profileContext = useOptionalProfiles();
  const profileDefaultLanguage = profileContext?.currentProfile?.defaultLanguage ?? null;
  const router = useRouter();
  const route = useWatchRouteParams();
  const type = guest?.snapshot.type ?? route.type;
  const fileId = guest?.snapshot.fileId ?? route.fileId;
  const mediaId = guest ? String(guest.snapshot.mediaId) : route.mediaId;
  const { routeStartSeconds, fromStart } = route;
  const isPartyGuest = Boolean(guest);
  const { room: guestRoom, status: guestStatus } = useWatchPartyGuest(guest);
  const guestRoomRef = useRef(guestRoom);
  guestRoomRef.current = guestRoom;
  const webHd = useWebHdArtwork();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playbackRequestedRef = useRef(!guest);
  const isPlaybackRequested = useCallback(() => playbackRequestedRef.current, []);
  const videoARef = useRef<HTMLVideoElement | null>(null);
  const stagingVideoRef = useRef<HTMLVideoElement | null>(null);
  const [activeVideoSlot, setActiveVideoSlot] = useState<"a" | "b">("a");
  const activeVideoSlotRef = useRef<"a" | "b">("a");
  activeVideoSlotRef.current = activeVideoSlot;
  const currentPlaybackEpochRef = useRef(`${type}:${fileId}:${activeVideoSlot}`);
  currentPlaybackEpochRef.current = `${type}:${fileId}:${activeVideoSlot}`;
  const attachVideoA = useCallback((video: HTMLVideoElement | null) => {
    video?.setAttribute("x-webkit-airplay", "allow");
    videoARef.current = video;
    if (activeVideoSlotRef.current === "a") videoRef.current = video;
  }, []);
  const attachStagingVideo = useCallback((video: HTMLVideoElement | null) => {
    video?.setAttribute("x-webkit-airplay", "allow");
    stagingVideoRef.current = video;
    if (activeVideoSlotRef.current === "b") videoRef.current = video;
  }, []);
  const qualityHandoffRef = useRef(false);
  const qualityHandoffInFlightRef = useRef(false);
  const pendingHlsOffsetRef = useRef(0);
  const usingHlsRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const scrubPointerIdRef = useRef<number | null>(null);
  const chaptersButtonRef = useRef<HTMLButtonElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hlsStartOffsetRef = useRef(0);
  const lastStableAbsoluteSecondsRef = useRef(0);
  const playbackBufferingRef = useRef(false);
  const scrubberBufferSeekTargetRef = useRef<number | null>(null);
  const progressInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const hideControlsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveProgressRef = useRef<(completed?: boolean) => Promise<void>>(
    async () => {},
  );
  const playbackCompletedRef = useRef(false);
  const seekToAbsoluteRef = useRef<(seconds: number) => void>(() => {});
  const spuriousRecoveryStateRef = useRef<SpuriousRecoveryState>({
    attempts: 0,
    lastEndedAtMs: 0,
    anchorSeconds: 0,
  });
  const volumeBeforeMuteRef = useRef(1);
  const playbackHasBegunRef = useRef(false);

  const [quality, setQuality] = useState<StreamQuality>("original");
  const [hlsStartOffset, setHlsStartOffset] = useState(0);
  const pendingStreamStartRef = useRef<number | null>(null);
  const streamRestartTargetsRef = useRef<Map<number, number>>(new Map());
  const wasUsingHlsRef = useRef(false);
  const [sourceDurationMs, setSourceDurationMs] = useState(0);
  const [streamGeneration, setStreamGeneration] = useState(0);
  const [availableQualities, setAvailableQualities] = useState<StreamQuality[]>([
    "original",
    "480p",
    "720p",
    "1080p",
  ]);
  const [sourceHeight, setSourceHeight] = useState<number | null>(null);
  const [sourceWidth, setSourceWidth] = useState<number | null>(null);
  const [transcodingEnabled, setTranscodingEnabled] = useState(true);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [selectedAudioTrackIndex, setSelectedAudioTrackIndex] = useState<number | null>(null);
  const [playbackAudioTrackIndex, setPlaybackAudioTrackIndex] = useState<number | null>(null);
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [bufferingMidPlayback, setBufferingMidPlayback] = useState(false);
  const [bufferedRanges, setBufferedRanges] = useState<Array<{ start: number; end: number }>>(
    [],
  );
  const [subtitleMenuOpen, setSubtitleMenuOpen] = useState(false);
  const [subtitleAppearanceOpen, setSubtitleAppearanceOpen] = useState(false);
  const [subtitleSearchOpen, setSubtitleSearchOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [scrubPreview, setScrubPreview] = useState<number | null>(null);
  const [optimisticAbsoluteSeconds, setOptimisticAbsoluteSeconds] = useState<number | null>(
    null,
  );
  const [timelineHoverPercent, setTimelineHoverPercent] = useState<number | null>(null);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(
    () => peekWatchPlaybackTitle(type, fileId),
  );
  const [mediaDetail, setMediaDetail] = useState<PlaybackMediaDetail | null>(null);
  const [posterPath, setPosterPath] = useState<string | null>(null);
  const [boundWatchItemKey, setBoundWatchItemKey] = useState(
    () => `${type}:${fileId}`,
  );
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const volumeRef = useRef(1);
  mutedRef.current = muted;
  volumeRef.current = volume;
  const [volumeMenuOpen, setVolumeMenuOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [playbackHasBegun, setPlaybackHasBegun] = useState(false);
  const [streamInfo, setStreamInfo] = useState<StreamInfo | null>(null);
  const { markers: playbackMarkers } = usePlaybackMarkers(type, fileId, streamInfo);
  const creditsMarker = playbackMarkers.find((marker) => marker.kind === "credits") ?? null;
  const creditsStartSeconds = creditsCountdownStartSeconds(creditsMarker, streamInfo?.durationMs ?? null);
  const [initialResumeSeconds, setInitialResumeSeconds] = useState<number | null>(null);
  const [videoDisplayMode, setVideoDisplayMode] = useState<VideoDisplayMode>("fit");
  const [partyDialogOpen, setPartyDialogOpen] = useState(false);
  const [guestNeedsPlay, setGuestNeedsPlay] = useState(false);
  const guestPlayPendingRef = useRef(false);
  const party = useWatchPartyHost(() => {
    const video = videoRef.current;
    const positionSeconds = optimisticAbsoluteSeconds ?? (
      video && video.readyState >= 1
        ? getPlaybackAbsoluteSeconds({
          usingHls: usingHlsRef.current,
          hlsStartOffset: hlsStartOffsetRef.current,
          relativeSeconds: video.currentTime,
        })
        : lastStableAbsoluteSecondsRef.current
    );
    return {
      positionSeconds,
      playing: Boolean(playbackRequestedRef.current && video &&
        !video.paused && !video.ended && !video.seeking && video.readyState >= 3 &&
        !playbackBufferingRef.current && !error),
    };
  });
  const inParty = isPartyGuest || Boolean(party.host);
  const inPartyRef = useRef(inParty);
  inPartyRef.current = inParty;

  useEffect(() => {
    setVideoDisplayMode(loadVideoDisplayMode());
  }, []);

  const cycleVideoDisplayModeSetting = useCallback(() => {
    setVideoDisplayMode((current) => {
      const next = cycleVideoDisplayMode(current);
      saveVideoDisplayMode(next);
      return next;
    });
  }, []);

  const watchItemKey = `${type}:${fileId}`;
  playbackHasBegunRef.current = playbackHasBegun;

  if (boundWatchItemKey !== watchItemKey) {
    // Drop the previous episode before paint so its last frame cannot show
    // while the next item's stream info is still loading.
    setBoundWatchItemKey(watchItemKey);
    setStreamInfo(null);
    setTitle(
      peekWatchPlaybackTitle(type, fileId) ||
        (mediaDetail?.id === Number(mediaId)
          ? buildPlaybackTitle(type, mediaDetail, fileId)
          : ""),
    );
    setChapterMenuOpen(false);
    setAudioMenuOpen(false);
    setInitialResumeSeconds(null);
    setPlaybackHasBegun(false);
    setPosterPath(posterPathForWatchItem(mediaDetail, type, fileId));
    setIsPlaying(false);
    setActiveVideoSlot("a");
    playbackHasBegunRef.current = false;
  }

  const getSubtitlePlaybackSeconds = useCallback(() => {
    const video = videoRef.current;
    if (!video) return 0;
    return resolveWebSubtitlePlaybackSeconds({
      usingHlsPlayback: usingHlsRef.current,
      videoCurrentTime: video.currentTime,
      streamStartSeconds: pendingStreamStartRef.current,
      hlsStartOffsetLive: hlsStartOffsetRef.current,
      hlsStartOffset,
      initialResumeSeconds,
      playbackActive: true,
    });
  }, [hlsStartOffset, initialResumeSeconds]);

  const {
    subtitles,
    activeSubtitle,
    activeVtt,
    subtitleError,
    subtitleListError,
    clearSubtitleError,
    setActiveSubtitle,
    prefetchMenuTracks,
    removeSubtitleTrack,
    refreshSubtitles,
    opensubtitlesConfigured,
    wyzieConfigured,
  } = useSubtitleTracks(
    fileId,
    type,
    videoRef,
    streamGeneration,
    0,
    { displayMode: "dom-overlay" },
  );
  const audioTracks = useMemo(() => streamInfo?.audioTracks ?? [], [streamInfo?.audioTracks]);
  const defaultAudioTrack = audioTracks.find((track) => track.streamIndex === streamInfo?.audioStreamIndex) ??
    audioTracks.find((track) => track.isDefault) ?? audioTracks[0] ?? null;
  const preferredInitialAudioTrack = findPreferredLanguageAudioTrack(
    audioTracks,
    profileDefaultLanguage,
  ) ?? defaultAudioTrack;
  const activeAudioTrack = audioTracks.find((track) => track.index === selectedAudioTrackIndex) ??
    preferredInitialAudioTrack;
  const hasAlternateAudio = audioTracks.length > 1;
  const canSwitchAudio = Boolean(transcodingEnabled && hasAlternateAudio);
  const activeSubtitleTrack = subtitles.find((track) => track.id === activeSubtitle) ?? null;
  const burnSubtitleId = activeSubtitleTrack?.kind === "bitmap" ? activeSubtitleTrack.id : null;
  const playbackStream = useMemo(
    () => resolvePlaybackStream(quality, streamInfo, {
      audioTrackIndex: playbackAudioTrackIndex,
      defaultAudioTrackIndex: defaultAudioTrack?.index ?? null,
      burnSubtitleId,
    }),
    [quality, streamInfo, playbackAudioTrackIndex, defaultAudioTrack?.index, burnSubtitleId],
  );
  const usingHlsPlayback = playbackStream.usingHls;
  if (boundWatchItemKey === watchItemKey && initialResumeSeconds !== null &&
      !qualityHandoffInFlightRef.current) {
    usingHlsRef.current = usingHlsPlayback;
  }
  const subtitleSync = useSubtitleSync(activeSubtitle);

  useEffect(() => {
    if (!subtitleMenuOpen) return;
    prefetchMenuTracks();
  }, [subtitleMenuOpen, prefetchMenuTracks]);

  const playbackArtworkHd = webHd ? "original" : true;
  const posterUrl = api.imageUrl(posterPath, { hd: playbackArtworkHd });
  const previewUrl = api.imageUrl(streamInfo?.previewPath ?? previewPathForWatchItem(
    mediaDetail?.id === Number(mediaId) ? mediaDetail : null, type, fileId,
  ), { hd: playbackArtworkHd });
  const { thumbnails, lookupCue } = useSeekThumbnails(
    fileId,
    type === "movie" ? "movie" : "episode",
    Boolean(fileId && !Number.isNaN(fileId)),
  );

  const backHref =
    mediaId && !Number.isNaN(parseInt(mediaId, 10))
      ? routes.media(parseInt(mediaId, 10))
      : routes.home();

  useEffect(() => {
    prefetchWatchExitTarget(router, backHref, mediaId);
  }, [router, backHref, mediaId]);

  const handlePlaybackFinished = useCallback(() => {
    router.push(backHref);
  }, [router, backHref]);

  const {
    countdown,
    countdownLabel,
    syncPlaybackProgress,
    notifyPlaybackEnded,
    cancelCountdown,
    playNextEpisodeNow,
  } = useNextEpisodeCountdown({
    type,
    fileId,
    mediaId,
    media: mediaDetail,
    creditsStartSeconds,
    enabled: !inParty,
    onNavigate: (href) => router.push(href),
    onFinished: handlePlaybackFinished,
  });

  useDocumentTitle(title || null);

  const desktopWatchPanelOpen = partyDialogOpen || chapterMenuOpen || watchMenuOpen({
    audioMenuOpen,
    subtitleMenuOpen,
    qualityMenuOpen,
    volumeMenuOpen,
    detailsOpen,
    subtitleAppearanceOpen,
    subtitleSearchOpen,
  });
  const desktopWatchPanelOpenRef = useRef(desktopWatchPanelOpen);
  desktopWatchPanelOpenRef.current = desktopWatchPanelOpen;

  const revealControls = useCallback((autoHide = true) => {
    setShowControls(true);
    if (hideControlsTimer.current) {
      clearTimeout(hideControlsTimer.current);
      hideControlsTimer.current = null;
    }
    if (scrubPointerIdRef.current !== null) return;
    const video = videoRef.current;
    if (
      !shouldScheduleWatchChromeHide({
        autoHideRequested: autoHide,
        playing: Boolean(video && !video.paused),
        panelOpen: desktopWatchPanelOpenRef.current,
      })
    ) {
      return;
    }
    hideControlsTimer.current = setTimeout(() => {
      hideControlsTimer.current = null;
      const playing = Boolean(videoRef.current && !videoRef.current.paused);
      if (
        !shouldScheduleWatchChromeHide({
          autoHideRequested: true,
          playing,
          panelOpen: desktopWatchPanelOpenRef.current,
        })
      ) {
        return;
      }
      setShowControls(false);
    }, WATCH_CONTROLS_IDLE_MS);
  }, []);

  useEffect(() => {
    if (desktopWatchPanelOpen) {
      setShowControls(true);
      if (hideControlsTimer.current) {
        clearTimeout(hideControlsTimer.current);
        hideControlsTimer.current = null;
      }
      return;
    }
    revealControls(true);
  }, [desktopWatchPanelOpen, revealControls]);

  const setVolumeLevel = useCallback((level: number) => {
    const clamped = Math.min(1, Math.max(0, level));
    setVolume(clamped);
    setMuted(clamped === 0);
    localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
    if (clamped > 0) {
      volumeBeforeMuteRef.current = clamped;
    }
  }, []);

  const toggleMute = useCallback(() => {
    if (muted || volume === 0) {
      const restore = volumeBeforeMuteRef.current || loadStoredVolume() || 1;
      setVolume(restore);
      setMuted(false);
      localStorage.setItem(VOLUME_STORAGE_KEY, String(restore));
      return;
    }

    volumeBeforeMuteRef.current = volume;
    setMuted(true);
  }, [muted, volume]);

  const updateBufferedPosition = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    const ranges = readAbsoluteScrubberBufferedRanges(video, {
      hlsStartOffset: usingHlsRef.current ? hlsStartOffsetRef.current : 0,
      usingHls: usingHlsRef.current,
      seekTargetSeconds: scrubberBufferSeekTargetRef.current,
    });
    if (ranges.length > 0) scrubberBufferSeekTargetRef.current = null;
    setBufferedRanges(ranges);
  }, []);
  const updateBufferedPositionRef = useRef(updateBufferedPosition);
  updateBufferedPositionRef.current = updateBufferedPosition;

  const saveProgress = useCallback(async (completed = false) => {
    const video = videoRef.current;
    if (!video || !fileId || initialResumeSeconds === null) return;

    const durationMs = Math.floor(
      sourceDurationMs || (video.duration ? video.duration * 1000 : 0),
    );
    if (!durationMs) return;
    if (completed) playbackCompletedRef.current = true;

    const liveSeconds = usingHlsRef.current
      ? hlsStartOffsetRef.current + video.currentTime
      : video.currentTime;

    // Never persist a regressed position. On a stream restart/recovery the
    // media element can momentarily report currentTime = 0 (or the HLS offset)
    // before the real playhead is restored; saveProgress runs in the playback
    // effect cleanup during exactly those restarts. lastStableAbsoluteSeconds
    // is only ever advanced by real playback or an explicit user seek (which
    // writes it directly, including backward seeks), so it is the trustworthy
    // floor for what to persist — this guarantees a user never loses their
    // spot to a transient reset.
    const stableSeconds = lastStableAbsoluteSecondsRef.current;
    const positionMs = resolveSavedProgressPositionMs({
      completed: playbackCompletedRef.current,
      durationMs,
      liveSeconds,
      stableSeconds,
    });

    // Guard against a bogus tiny position when we know we were further along.
    if (positionMs <= 0) return;

    const parsedMediaId =
      mediaId && Number.isFinite(parseInt(mediaId, 10))
        ? parseInt(mediaId, 10)
        : undefined;
    const homeProgress = parsedMediaId
      ? {
          type: type === "movie" ? "movie" as const : "episode" as const,
          fileId,
          mediaId: parsedMediaId,
          positionMs,
          durationMs,
          completed: completed || playbackCompletedRef.current,
          media: mediaDetail,
          title: title || null,
          posterPath,
        }
      : undefined;

    await api
      .saveProgress(
        {
          itemType: type === "movie" ? "movie" : "episode",
          itemId: fileId,
          positionMs,
          durationMs,
        },
        {
          mediaId: parsedMediaId,
          homeProgress,
        },
      )
      .catch(() => {});
  }, [
    fileId,
    type,
    initialResumeSeconds,
    sourceDurationMs,
    mediaId,
    mediaDetail,
    title,
    posterPath,
  ]);

  useEffect(() => {
    // The previous stream's cleanup runs before this effect. Until then its
    // progress writer must still point at the outgoing file.
    saveProgressRef.current = saveProgress;
  }, [saveProgress]);

  const requestStreamRestartAt = useCallback((absoluteSeconds: number) => {
    pendingStreamStartRef.current = absoluteSeconds;
    setStreamGeneration((generation) => {
      registerStreamRestartTarget(
        streamRestartTargetsRef.current,
        generation + 1,
        absoluteSeconds,
      );
      return generation + 1;
    });
  }, []);

  const changeQuality = useCallback(
    (nextQuality: StreamQuality) => {
      const video = videoRef.current;
      if (video) {
        const absoluteTime = getPlaybackRestartSeconds({
          usingHls: usingHlsRef.current,
          hlsStartOffset: hlsStartOffsetRef.current,
          relativeSeconds: video.currentTime,
          stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
        });
        lastStableAbsoluteSecondsRef.current = absoluteTime;
        requestStreamRestartAt(absoluteTime);
      }
      qualityHandoffRef.current = playbackHasBegunRef.current;
      qualityHandoffInFlightRef.current = qualityHandoffRef.current;
      setQuality(nextQuality);
      if (fileId && !Number.isNaN(fileId)) {
        persistPlaybackQuality(nextQuality, {
          itemType: type === "movie" ? "movie" : "episode",
          itemId: fileId,
        });
      }
      setQualityMenuOpen(false);
      setError(null);
      revealControls(true);
    },
    [fileId, revealControls, type, requestStreamRestartAt],
  );

  const restartPlaybackForTrackChange = useCallback(() => {
    if (!playbackHasBegunRef.current) return;
    const video = videoRef.current;
    if (!video) return;
    const absoluteTime = getPlaybackRestartSeconds({
      usingHls: usingHlsRef.current,
      hlsStartOffset: hlsStartOffsetRef.current,
      relativeSeconds: video.currentTime,
      stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
    });
    lastStableAbsoluteSecondsRef.current = absoluteTime;
    requestStreamRestartAt(absoluteTime);
    qualityHandoffRef.current = true;
    qualityHandoffInFlightRef.current = true;
  }, [requestStreamRestartAt]);

  const changeAudioTrack = useCallback(
    (trackIndex: number) => {
      const track = audioTracks.find((option) => option.index === trackIndex);
      if (!track || !canSwitchAudio) return;
      if (playbackAudioTrackIndex !== trackIndex) {
        restartPlaybackForTrackChange();
        setSelectedAudioTrackIndex(trackIndex);
        setPlaybackAudioTrackIndex(trackIndex);
      }
      setAudioMenuOpen(false);
      setQualityMenuOpen(false);
      setSubtitleMenuOpen(false);
      setError(null);
      revealControls(true);
    },
    [
      audioTracks,
      canSwitchAudio,
      playbackAudioTrackIndex,
      restartPlaybackForTrackChange,
      revealControls,
    ],
  );

  const selectSubtitle = useCallback(
    (subtitleId: number | null) => {
      const nextTrack = subtitles.find((track) => track.id === subtitleId) ?? null;
      if (nextTrack?.kind === "bitmap" && !transcodingEnabled) {
        setError("Enable transcoding to display bitmap subtitles.");
        return;
      }
      const nextBurnId = nextTrack?.kind === "bitmap" ? nextTrack.id : null;
      if (nextBurnId !== burnSubtitleId) {
        restartPlaybackForTrackChange();
      }
      setActiveSubtitle(subtitleId);
      setSubtitleMenuOpen(false);
      setError(null);
      revealControls(true);
    },
    [
      burnSubtitleId,
      restartPlaybackForTrackChange,
      revealControls,
      setActiveSubtitle,
      subtitles,
      transcodingEnabled,
    ],
  );

  useEffect(() => {
    playbackRequestedRef.current = true;
    setStreamGeneration(0);
    scrubPointerIdRef.current = null;
    setScrubPreview(null);
    setTimelineHoverPercent(null);
    setOptimisticAbsoluteSeconds(null);
    scrubberBufferSeekTargetRef.current = null;
    setBufferedRanges([]);
    pendingStreamStartRef.current = null;
    streamRestartTargetsRef.current.clear();
    setPlaybackHasBegun(false);
    playbackHasBegunRef.current = false;
    playbackCompletedRef.current = false;
    qualityHandoffInFlightRef.current = false;
    setActiveVideoSlot("a");
    lastStableAbsoluteSecondsRef.current = 0;
    hlsStartOffsetRef.current = 0;
    setHlsStartOffset(0);
  }, [fileId, type]);

  useEffect(() => {
    const isPreparingPlayback = initialResumeSeconds === null || !streamInfo;
    if (!isPreparingPlayback && isPlaying && !buffering) {
      setPlaybackHasBegun(true);
      playbackHasBegunRef.current = true;
    }
  }, [initialResumeSeconds, streamInfo, isPlaying, buffering]);

  useEffect(() => {
    if (!fileId || Number.isNaN(fileId)) return;

    let cancelled = false;
    setInitialResumeSeconds(null);

    detectClientCapabilities()
      .then((capabilities) =>
        api.getStreamInfo(
          fileId,
          type === "movie" ? "movie" : "episode",
          capabilities,
        ),
      )
      .then((info) => {
        if (cancelled || info.id !== fileId) return;
        setStreamInfo(info);
        if (info.posterPath) {
          setPosterPath(info.posterPath);
        }
        setAvailableQualities(info.availableQualities);
        setSourceHeight(info.height ?? null);
        setSourceWidth(info.width ?? null);
        setSourceDurationMs(info.durationMs ?? 0);
        setTranscodingEnabled(info.transcodingEnabled);
        const tracks = info.audioTracks ?? [];
        const primaryAudio = tracks.find(
          (track) => track.streamIndex === info.audioStreamIndex,
        ) ?? tracks.find((track) => track.isDefault) ?? tracks[0] ?? null;
        const preferredAudio = findPreferredLanguageAudioTrack(tracks, profileDefaultLanguage) ??
          primaryAudio;
        setSelectedAudioTrackIndex(null);
        setPlaybackAudioTrackIndex(preferredAudio?.index ?? null);

        const session = resolveWatchSessionQuality(info, {
          itemType: type === "movie" ? "movie" : "episode",
          itemId: fileId,
        });
        setQuality(session.quality);
        setError(session.error);

        const positionMs = info.watchProgress?.positionMs ?? 0;
        const durationMs =
          info.watchProgress?.durationMs ?? info.durationMs ?? 0;
        const resumeSeconds = resolveWatchInitialResumeSeconds({
          fromStart,
          routeStartSeconds,
          positionMs,
          durationMs,
        });
        if (fromStart && !isPartyGuest) {
          void api.saveProgress({
            itemType: type,
            itemId: fileId,
            positionMs: 0,
            durationMs: durationMs || undefined,
          });
        }
        const activeRoom = guestRoomRef.current;
        setInitialResumeSeconds(activeRoom
          ? Math.min(projectedPartyPosition(activeRoom), info.durationMs ? info.durationMs / 1000 : Infinity)
          : resumeSeconds);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        setError("Could not load this video. Check your connection and try again.");
        setInitialResumeSeconds(0);
      });
    return () => {
      cancelled = true;
    };
  }, [fileId, type, routeStartSeconds, fromStart, isPartyGuest, profileDefaultLanguage]);

  useEffect(() => {
    setVolume(loadStoredVolume());
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = muted ? 0 : Math.max(volume, 0.01);
    video.muted = muted;
  }, [volume, muted, activeVideoSlot]);

  useLayoutEffect(() => {
    videoRef.current =
      activeVideoSlot === "a" ? videoARef.current : stagingVideoRef.current;
  }, [activeVideoSlot]);

  useEffect(() => {
    if (!fileId || Number.isNaN(fileId) || !mediaId) return;

    let cancelled = false;
    api
      .getMedia(parseInt(mediaId, 10), { force: true })
      .then((data) => {
        if (cancelled) return;
        const media = data as unknown as MediaDetail;
        setMediaDetail(media);
        setTitle(buildPlaybackTitle(type, media, fileId));
        warmNextEpisodeArtwork(type, media, fileId);

        if (type === "episode") {
          const episode = findEpisode(media, fileId);
          setPosterPath(episode?.stillPath ?? media.posterPath ?? null);
          return;
        }

        setPosterPath(media.posterPath ?? null);
      })
      .catch((err) => {
        if (!cancelled) console.error(err);
      });
    return () => {
      cancelled = true;
    };
  }, [mediaId, fileId, type]);

  useEffect(() => {
    const video = videoRef.current ?? videoARef.current;
    if (!video || !fileId || Number.isNaN(fileId) || initialResumeSeconds === null) {
      return;
    }
    if (!streamInfo) {
      return;
    }
    if (
      streamInfo &&
      (streamInfo.id !== fileId ||
        streamInfo.type !== (type === "movie" ? "movie" : "episode"))
    ) {
      return;
    }

    const playback = resolvePlaybackStream(quality, streamInfo);
    if (!playback.usingHls && playback.audioCompatNotice) {
      return;
    }

    const stream = playback;
    const usingHls = stream.usingHls;
    const qualityHandoff = qualityHandoffRef.current;
    qualityHandoffRef.current = false;

    const explicitStreamStart =
      consumeStreamRestartTarget(
        streamRestartTargetsRef.current,
        streamGeneration,
      ) ?? pendingStreamStartRef.current;
    if (explicitStreamStart !== null) {
      pendingStreamStartRef.current = null;
    }

    const startAt = resolvePlaybackStartSeconds({
      streamStartSeconds: explicitStreamStart,
      initialResumeSeconds,
      streamGeneration,
      usingHls: usingHlsRef.current,
      hlsStartOffset: hlsStartOffsetRef.current,
      relativeSeconds: video.currentTime,
      stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
    });

    if (wasUsingHlsRef.current && !usingHls && !qualityHandoff && !inPartyRef.current) {
      void api.stopStream(fileId, type).catch(() => {});
    }
    if (!qualityHandoff) {
      wasUsingHlsRef.current = usingHls;
    }

    const url = api.streamUrl(
      fileId,
      type === "movie" ? "movie" : "episode",
      quality,
      usingHls ? startAt : undefined,
      streamGeneration,
      stream.hlsQuality,
      playbackAudioTrackIndex,
      burnSubtitleId,
      streamInfo.airPlayToken,
    );

    let cancelled = false;
    let failed = false;
    let webPlayback: ReturnType<typeof startWebPlayback> | null = null;
    let stopHandoffPoll: (() => void) | null = null;
    let stopStartupWatch: (() => void) | undefined;

    const onFatalError = (message = "Playback failed. Try a lower quality or Original.") => {
      if (cancelled || failed) return;
      failed = true;
      stopStartupWatch?.();
      qualityHandoffInFlightRef.current = false;
      setOptimisticAbsoluteSeconds(null);
      playbackBufferingRef.current = false;
      setBuffering(false);
      setBufferingMidPlayback(false);
      setError(message);
    };

    const incomingVideo =
      activeVideoSlotRef.current === "a"
        ? stagingVideoRef.current
        : videoARef.current;
    const activeWebVideo = () =>
      activeVideoSlotRef.current === "a"
        ? videoARef.current
        : stagingVideoRef.current;

    if (qualityHandoff && incomingVideo && incomingVideo !== video) {
      const outgoing = video;
      const incoming = incomingVideo;
      const outgoingTimeAtRequest = outgoing.currentTime;
      incoming.muted = true;
      incoming.playsInline = true;
      lastStableAbsoluteSecondsRef.current = startAt;
      pendingHlsOffsetRef.current = usingHls ? startAt : 0;

      void (async () => {
        try {
          const HlsConstructor = usingHls ? await loadHls() : undefined;
          if (cancelled) return;
          webPlayback = startWebPlayback({
            HlsConstructor,
            video: incoming,
            url,
            usingHls,
            startAt,
            isPlaybackRequested,
            onFatalError,
            onNetworkError: () => reportServerUnreachable("playback"),
            onBufferUpdate: () => {},
            onSourceReady: notifyWebPlaybackSourceReady,
          });
          if (cancelled) {
            webPlayback.cleanup();
            return;
          }
          stopHandoffPoll = attachQualityHandoffPoller({
            incoming,
            getOutgoing: () => outgoing,
            outgoingTimeAtRequest,
            incomingIsHls: usingHls,
            incomingStartAt: startAt,
            onSwap: () => {
              if (cancelled) return;
              const resumeIncoming = isPlaybackRequested() && !outgoing.paused;
              incoming.muted = mutedRef.current;
              incoming.volume = mutedRef.current ? 0 : Math.max(volumeRef.current, 0.01);
              destroyHlsInstance(hlsRef.current);
              hlsRef.current = webPlayback?.hls ?? null;
              outgoing.pause();
              outgoing.removeAttribute("src");
              outgoing.load();
              if (resumeIncoming) {
                void incoming.play().catch(() => {});
              } else {
                incoming.pause();
              }
              const shouldStopOutgoingHls = wasUsingHlsRef.current && !usingHls;
              hlsStartOffsetRef.current = pendingHlsOffsetRef.current;
              setHlsStartOffset(pendingHlsOffsetRef.current);
              qualityHandoffInFlightRef.current = false;
              usingHlsRef.current = usingHls;
              wasUsingHlsRef.current = usingHls;
              setActiveVideoSlot((slot) => (slot === "a" ? "b" : "a"));
              if (shouldStopOutgoingHls) {
                if (!inPartyRef.current) void api.stopStream(fileId, type).catch(() => {});
              }
            },
          });
        } catch (err) {
          console.error(err);
          if (!cancelled) onFatalError();
        }
      })();

      progressInterval.current = setInterval(() => saveProgressRef.current(), PROGRESS_SAVE_MS);

      return () => {
        cancelled = true;
        stopHandoffPoll?.();
        if (progressInterval.current) clearInterval(progressInterval.current);
        saveProgressRef.current();
        if (qualityHandoffRef.current && incoming === activeWebVideo()) return;
        incoming.pause();
        incoming.removeAttribute("src");
        incoming.load();
        webPlayback?.cleanup();
      };
    }

    setError(null);
    setBuffering(true);
    setBufferedRanges([]);
    setBufferingMidPlayback(false);
    spuriousRecoveryStateRef.current = {
      attempts: 0,
      lastEndedAtMs: 0,
      anchorSeconds: 0,
    };

    if (hlsRef.current) {
      destroyHlsInstance(hlsRef.current);
      hlsRef.current = null;
    }

    video.removeAttribute("src");
    video.load();

    hlsStartOffsetRef.current = usingHls ? startAt : 0;
    pendingHlsOffsetRef.current = hlsStartOffsetRef.current;
    if (usingHls) {
      setHlsStartOffset(startAt);
    } else {
      setHlsStartOffset(0);
    }
    lastStableAbsoluteSecondsRef.current = startAt;
    qualityHandoffInFlightRef.current = false;

    video.pause();
    video.currentTime = 0;
    setCurrentTime(usingHls || startAt <= 0 ? 0 : startAt);

    const releaseVideo = () => {
      webPlayback?.cleanup();
      webPlayback = null;
      hlsRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };

    if (usingHls) {
      stopStartupWatch = observeWebPlaybackStartup({
        video,
        timeoutMs: HLS_STARTUP_TIMEOUT_MS,
        allowPausedReady: isPartyGuest,
        onReady: () => {
          playbackBufferingRef.current = false;
          setBuffering(false);
          setBufferingMidPlayback(false);
          setIsPlaying(!video.paused);
          if (!video.paused) {
            playbackHasBegunRef.current = true;
            setPlaybackHasBegun(true);
          }
        },
        onTimeout: () => {
          onFatalError(HLS_STARTUP_TIMEOUT_MESSAGE);
          releaseVideo();
        },
      });
    }

    void (async () => {
      try {
        const HlsConstructor = usingHls ? await loadHls() : undefined;
        if (cancelled || failed) return;

        webPlayback = startWebPlayback({
          HlsConstructor,
          video,
          url,
          usingHls,
          startAt,
          isPlaybackRequested,
          onFatalError,
          onNetworkError: () => reportServerUnreachable("playback"),
          onBufferUpdate: () => updateBufferedPositionRef.current(),
          onSeekComplete: (seconds) => setCurrentTime(seconds),
          onSourceReady: notifyWebPlaybackSourceReady,
        });

        if (cancelled) {
          webPlayback.cleanup();
          return;
        }

        hlsRef.current = webPlayback.hls;
      } catch (err) {
        console.error(err);
        if (!cancelled) onFatalError();
      }
    })();

    progressInterval.current = setInterval(() => saveProgressRef.current(), PROGRESS_SAVE_MS);

    return () => {
      cancelled = true;
      stopStartupWatch?.();
      if (progressInterval.current) clearInterval(progressInterval.current);
      saveProgressRef.current();
      if (qualityHandoffRef.current) return;
      releaseVideo();
    };
  }, [fileId, type, quality, streamGeneration, initialResumeSeconds, streamInfo, isPlaybackRequested, playbackAudioTrackIndex, burnSubtitleId, isPartyGuest]);

  // Keep the buffer status bar in sync on a steady cadence. Buffer events
  // (`progress`, hls.js BUFFER_APPENDED) are sparse and browser-throttled, and
  // stop entirely while paused — so relying on them alone leaves the displayed
  // buffered range stale. Polling video.buffered directly guarantees the bar
  // consistently reflects how much is actually buffered ahead, playing or not.
  useEffect(() => {
    if (!fileId || Number.isNaN(fileId)) return;
    const interval = setInterval(() => {
      updateBufferedPositionRef.current();
    }, 500);
    return () => clearInterval(interval);
  }, [fileId]);

  useEffect(() => {
    if (!Number.isSafeInteger(fileId) || fileId <= 0) return;
    return () => {
      if (!inPartyRef.current) void api.stopStream(fileId, type).catch(() => {});
    };
  }, [fileId, type]);

  useEffect(() => {
    const onPageHide = (event: PageTransitionEvent) => {
      if (!fileId) return;
      if (!event.persisted && !inPartyRef.current) {
        void api.stopStream(fileId, type, { keepalive: true }).catch(() => {});
      }

      const video = videoRef.current;
      if (!video) return;

      const durationMs = Math.floor(
        sourceDurationMs || (video.duration ? video.duration * 1000 : 0),
      );
      if (!durationMs) return;

      const liveSeconds = usingHlsRef.current
        ? hlsStartOffsetRef.current + video.currentTime
        : video.currentTime;
      // Same regression guard as saveProgress — never persist a spot behind
      // the last known-good position.
      const positionSeconds = Math.max(liveSeconds, lastStableAbsoluteSecondsRef.current);
      if (positionSeconds <= 0) return;

      void api
        .saveProgress(
          {
            itemType: type === "movie" ? "movie" : "episode",
            itemId: fileId,
            positionMs: Math.floor(positionSeconds * 1000),
            durationMs,
          },
          { keepalive: true },
        )
        .catch(() => {});
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [fileId, type, usingHlsPlayback, sourceDurationMs]);

  useVideoPlaybackEvents({
    videoRef,
    enabled: Boolean(fileId && !Number.isNaN(fileId)),
    usingHlsPlayback,
    hlsStartOffset,
    optimisticAbsoluteSeconds,
    mediaEpoch: currentPlaybackEpochRef.current,
    handlers: {
      onPlay: () => {
        setIsPlaying(true);
        revealControls(true);
      },
      onPause: () => {
        // Engine buffer-gate holds pause the element without user intent.
        if (videoRef.current?.getAttribute("data-buffer-gate") === "1") {
          return;
        }
        setIsPlaying(false);
        revealControls(false);
      },
      onSaveProgress: () => {
        if (videoRef.current?.getAttribute("data-buffer-gate") === "1") {
          return;
        }
        saveProgress();
      },
      onBufferUpdate: updateBufferedPosition,
      onEnded: (attachedEpoch) => {
        const endedEpoch = currentPlaybackEpochRef.current;
        if (attachedEpoch !== endedEpoch) return;
        const video = videoRef.current;
        const sourceSeconds = (sourceDurationMs || 0) / 1000;
        if (
          video &&
          isSpuriousHlsEnded({
            usingHls: usingHlsPlayback,
            relativeSeconds: video.currentTime,
            hlsStartOffset: hlsStartOffsetRef.current,
            sourceDurationSeconds: sourceSeconds,
            playlistRelativeSeconds: video.duration,
          })
        ) {
          if (!isPlaybackRequested()) return;
          // Never lose the viewer's spot: pin to the later of live playhead
          // and last stable progress (guards against currentTime briefly 0).
          const absoluteResume = Math.max(
            hlsStartOffsetRef.current + video.currentTime,
            lastStableAbsoluteSecondsRef.current,
          );
          lastStableAbsoluteSecondsRef.current = absoluteResume;
          setBuffering(true);

          const decision = resolveSpuriousRecovery({
            state: spuriousRecoveryStateRef.current,
            nowMs: Date.now(),
            relativeSeconds: video.currentTime,
          });
          spuriousRecoveryStateRef.current = decision.next;

          // Prefer in-place recovery (no seek, no stream restart). Only
          // rebuild the HLS session when the element is gone — still at the
          // exact pinned absolute second, never a skip or rewind.
          if (hlsRef.current) {
            recoverHlsPlaybackAtPlaylistEnd(video, hlsRef.current);
          } else {
            requestStreamRestartAt(absoluteResume);
          }
          return;
        }
        spuriousRecoveryStateRef.current = {
          attempts: 0,
          lastEndedAtMs: 0,
          anchorSeconds: 0,
        };
        setIsPlaying(false);
        void saveProgressRef.current(true).then(() => {
          if (currentPlaybackEpochRef.current !== endedEpoch) return;
          if (!inParty) notifyPlaybackEnded();
        });
      },
      onCurrentTime: (seconds) => {
        setCurrentTime(seconds);
        const absoluteTime = usingHlsPlayback
          ? hlsStartOffsetRef.current + seconds
          : seconds;
        const durationSeconds =
          (sourceDurationMs || 0) / 1000 ||
          (duration > 0
            ? usingHlsPlayback
              ? hlsStartOffsetRef.current + duration
              : duration
            : 0);
        syncPlaybackProgress(absoluteTime, durationSeconds);
        if (!playbackBufferingRef.current) {
          lastStableAbsoluteSecondsRef.current = nextStableAbsoluteSeconds(
            lastStableAbsoluteSecondsRef.current,
            absoluteTime,
          );
          // Sustained healthy playback past the last spurious-ended boundary
          // means recovery worked — clear the budget so it can't accumulate
          // across the whole stream and force a needless restart later.
          const recovery = spuriousRecoveryStateRef.current;
          if (
            recovery.attempts > 0 &&
            seconds - recovery.anchorSeconds >= SPURIOUS_RECOVERY_PROGRESS_SECONDS
          ) {
            spuriousRecoveryStateRef.current = {
              attempts: 0,
              lastEndedAtMs: 0,
              anchorSeconds: 0,
            };
          }
        }
      },
      onDuration: setDuration,
      onBuffering: (nextBuffering, midPlayback) => {
        playbackBufferingRef.current = nextBuffering || midPlayback;
        setBuffering(nextBuffering);
        setBufferingMidPlayback(midPlayback);
      },
      onSeekResolved: (actual) => {
        if (optimisticAbsoluteSeconds === null) return;
        if (Math.abs(actual - optimisticAbsoluteSeconds) < 1.5) {
          const video = videoRef.current;
          if (video) setCurrentTime(video.currentTime);
          setOptimisticAbsoluteSeconds(null);
        }
      },
    },
  });

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    return () => {
      if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    };
  }, []);

  const handleTvCast = useCallback(async (): Promise<TvCastPayload> => {
    const video = videoRef.current;
    const itemType = type === "movie" ? "movie" : "episode";
    return {
      fileId,
      type: itemType,
      title: title || undefined,
      posterPath,
      mediaId:
        mediaId && !Number.isNaN(parseInt(mediaId, 10))
          ? parseInt(mediaId, 10)
          : undefined,
      startTimeMs: video
        ? Math.floor(
            (usingHlsPlayback ? hlsStartOffset + video.currentTime : video.currentTime) *
              1000,
          )
        : 0,
    };
  }, [fileId, type, title, posterPath, mediaId, usingHlsPlayback, hlsStartOffset]);

  const setPlaybackRequested = useCallback((playing: boolean) => {
    if (isPartyGuest) return;
    const video = videoRef.current;
    if (!video) return;

    // Record intent before pause() queues its media event. Stream callbacks
    // and tab visibility can otherwise restart the video before that event.
    playbackRequestedRef.current = playing;
    if (playing) {
      if (video.paused) void video.play().catch(() => {});
    } else {
      video.pause();
    }
    revealControls(playing);
  }, [isPartyGuest, revealControls]);

  const handleCast = useCallback(async () => {
    const video = videoRef.current;
    const prepared = await api.prepareCast({
      fileId,
      type: type === "movie" ? "movie" : "episode",
      subtitleId: activeSubtitle ?? undefined,
      title: title || undefined,
      posterPath,
      startTimeMs: video
        ? Math.floor(
            (usingHlsPlayback ? hlsStartOffset + video.currentTime : video.currentTime) *
              1000,
          )
        : 0,
    });

    setPlaybackRequested(false);

    return {
      contentUrl: prepared.contentUrl,
      contentType: prepared.contentType,
      title: prepared.title,
      durationSeconds: prepared.durationSeconds,
      posterUrl: prepared.posterUrl,
      subtitleUrl: prepared.subtitleUrl,
      subtitleLanguage: subtitles.find((s) => s.id === activeSubtitle)?.language,
      startTime: prepared.startTime,
    };
  }, [fileId, type, activeSubtitle, title, posterPath, subtitles, usingHlsPlayback, hlsStartOffset, setPlaybackRequested]);

  const absoluteCurrentTime = getPlaybackAbsoluteSeconds({
    usingHls: usingHlsRef.current,
    hlsStartOffset: hlsStartOffsetRef.current,
    relativeSeconds: currentTime,
  });
  const absoluteDurationMs = resolveScrubberDurationMs({
    sourceDurationMs,
    elementDurationSeconds: duration,
    hlsStartOffset: usingHlsPlayback ? hlsStartOffsetRef.current : 0,
    usingHls: usingHlsPlayback,
  });
  const totalDurationSeconds =
    absoluteDurationMs > 0 ? absoluteDurationMs / 1000 : 0;
  const chapters = streamInfo?.chapters ?? [];
  const currentChapterIndex = activeWatchChapterIndex(chapters,
    Math.round((optimisticAbsoluteSeconds ?? absoluteCurrentTime) * 1000));
  const currentChapter = chapters[currentChapterIndex];
  const canOpenChapters = !isPartyGuest && chapters.length > 0 && totalDurationSeconds > 0 && !error && !countdown;
  useEffect(() => {
    if (!canOpenChapters) setChapterMenuOpen(false);
  }, [canOpenChapters]);
  const progress =
    absoluteDurationMs > 0 ? (absoluteCurrentTime * 1000) / absoluteDurationMs * 100 : 0;
  const optimisticProgressPercent =
    optimisticAbsoluteSeconds !== null && absoluteDurationMs > 0
      ? ((optimisticAbsoluteSeconds * 1000) / absoluteDurationMs) * 100
      : null;
  const isOptimisticScrub = scrubPreview !== null || optimisticAbsoluteSeconds !== null;
  const displayedProgress = scrubPreview ?? optimisticProgressPercent ?? progress;

  const skipPromptPosition = optimisticAbsoluteSeconds ?? absoluteCurrentTime;
  const activeSkipMarker = activePlaybackMarker(playbackMarkers, skipPromptPosition);
  const skipPromptFaded = shouldFadeSkipIntroPrompt(
    activeSkipMarker,
    skipPromptPosition,
    totalDurationSeconds,
  );
  const displayedAbsoluteTime =
    scrubPreview !== null && absoluteDurationMs > 0
      ? (scrubPreview / 100) * totalDurationSeconds
      : optimisticAbsoluteSeconds !== null
        ? optimisticAbsoluteSeconds
        : absoluteCurrentTime;
  const timelinePreviewPercent =
    scrubPreview ?? timelineHoverPercent ?? optimisticProgressPercent;
  const showTimelinePreview =
    timelinePreviewPercent !== null &&
    (scrubPreview !== null || timelineHoverPercent !== null || optimisticAbsoluteSeconds !== null);
  const timelinePreviewMs =
    timelinePreviewPercent !== null && absoluteDurationMs > 0
      ? (timelinePreviewPercent / 100) * absoluteDurationMs
      : null;
  const toTimelinePercent = (seconds: number) =>
    absoluteDurationMs > 0
      ? Math.min(100, Math.max(0, ((seconds * 1000) / absoluteDurationMs) * 100))
      : 0;

  const seekToAbsolute = useCallback(
    (targetSeconds: number, silent = false) => {
      const video = videoRef.current;
      if (!video || !totalDurationSeconds || (isPartyGuest && !silent)) return;

      const clamped = Math.max(0, Math.min(targetSeconds, totalDurationSeconds));
      scrubberBufferSeekTargetRef.current = clamped;
      setBufferedRanges([]);
      setOptimisticAbsoluteSeconds(clamped);
      lastStableAbsoluteSecondsRef.current = clamped;

      if (!usingHlsPlayback) {
        video.currentTime = clamped;
        if (!silent) revealControls(true);
        return;
      }

      const seekAction = resolveHlsSeekAction({
        targetAbsoluteSeconds: clamped,
        hlsStartOffset: hlsStartOffsetRef.current,
        seekableEndRelative: getVideoSeekableEnd(video),
        videoReadyState: video.readyState,
      });

      if (seekAction.kind === "restart") {
        requestStreamRestartAt(seekAction.absoluteSeconds);
        setBuffering(true);
        if (!silent) revealControls(true);
        return;
      }

      video.currentTime = seekAction.relativeSeconds;
      setCurrentTime(seekAction.relativeSeconds);
      if (!silent) revealControls(true);
    },
    [totalDurationSeconds, usingHlsPlayback, revealControls, requestStreamRestartAt, isPartyGuest],
  );

  seekToAbsoluteRef.current = seekToAbsolute;

  const playAsGuest = useCallback((fromGesture = false) => {
    const video = videoRef.current;
    if (!video || (guestPlayPendingRef.current && !fromGesture)) return;
    playbackRequestedRef.current = true;
    guestPlayPendingRef.current = true;
    void video.play().then(() => setGuestNeedsPlay(false), (reason: unknown) => {
      if (reason instanceof DOMException && reason.name === "NotAllowedError") {
        playbackRequestedRef.current = false;
        setGuestNeedsPlay(true);
      }
    }).finally(() => { guestPlayPendingRef.current = false; });
  }, []);

  useEffect(() => {
    if (!guestRoom) return;
    const video = videoRef.current;
    if (!video) return;
    const playing = guestStatus === "connected" && guestRoom.snapshot.playing;
    if (!playing) {
      playbackRequestedRef.current = false;
      if (!video.paused) video.pause();
      if (video.playbackRate !== 1) video.playbackRate = 1;
    }
    if (guestStatus !== "connected" || error || !totalDurationSeconds ||
        video.readyState < 1 || video.seeking || qualityHandoffInFlightRef.current) return;
    const target = Math.min(totalDurationSeconds, projectedPartyPosition(guestRoom));
    const current = getPlaybackAbsoluteSeconds({
      usingHls: usingHlsRef.current,
      hlsStartOffset: hlsStartOffsetRef.current,
      relativeSeconds: video.currentTime,
    });
    const correction = partyPlaybackCorrection(target - current, playing);
    if (correction.seek) seekToAbsolute(target, true);
    if (video.playbackRate !== correction.rate) video.playbackRate = correction.rate;
    if (playing && video.paused && !guestNeedsPlay && target < totalDurationSeconds - 0.1) {
      // Don't start an outgoing element while an HLS seek is replacing it.
      if (!correction.seek) playAsGuest();
    }
  }, [guestRoom, guestStatus, error, totalDurationSeconds, seekToAbsolute, activeVideoSlot, guestNeedsPlay, playAsGuest]);

  usePlaybackActivity(Boolean(streamInfo && !error && isPlaying));
  usePlaybackPresence({
    enabled: Boolean(
      fileId &&
      Number.isFinite(fileId) &&
      streamInfo?.id === fileId &&
      streamInfo.type === (type === "movie" ? "movie" : "episode") &&
      !error,
    ),
    itemType: type === "movie" ? "movie" : "episode",
    itemId: fileId,
    state: isPlaying ? "playing" : "paused",
  });

  usePlaybackVisibility({
    enabled: Boolean(fileId && !Number.isNaN(fileId)),
    onSaveProgress: saveProgress,
    onVisible: () => {
      if (!usingHlsPlayback) return;
      const video = videoRef.current;
      if (!video) return;
      catchUpHlsPlayback(video, hlsRef.current, isPlaybackRequested());
    },
  });

  const seekToPercent = useCallback(
    (percent: number) => {
      if (!totalDurationSeconds) return;
      seekToAbsolute((percent / 100) * totalDurationSeconds);
    },
    [totalDurationSeconds, seekToAbsolute],
  );

  const skipRelative = useCallback(
    (deltaSeconds: number) => {
      seekToAbsolute((optimisticAbsoluteSeconds ?? absoluteCurrentTime) + deltaSeconds);
    },
    [absoluteCurrentTime, optimisticAbsoluteSeconds, seekToAbsolute],
  );
  const isPreparing = initialResumeSeconds === null;
  const showPosterBackdrop = !playbackHasBegun && !error;
  const showInitialLoading =
    (isPreparing || (buffering && !playbackHasBegun)) &&
    !error &&
    !(!usingHlsPlayback && optimisticAbsoluteSeconds !== null);
  const showBufferingBar =
    bufferingMidPlayback && playbackHasBegun && !error && !showInitialLoading;
  const hidePlaybackSubtitles =
    Boolean(error) ||
    chapterMenuOpen ||
    qualityMenuOpen ||
    volumeMenuOpen ||
    subtitleSearchOpen ||
    detailsOpen;
  const togglePlay = useCallback(() => {
    if (isPartyGuest) return;
    const video = videoRef.current;
    if (!video) return;
    setPlaybackRequested(video.paused);
  }, [isPartyGuest, setPlaybackRequested]);

  const handleControlsBackdropClick = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest("button, a, input, select, textarea, [role='dialog'], .watch-menu-panel")) {
      return;
    }
    togglePlay();
  }, [togglePlay]);

  useMediaSession({
    title,
    posterUrl,
    isPlaying,
    enabled: !isPartyGuest,
    onPlay: () => setPlaybackRequested(true),
    onPause: () => setPlaybackRequested(false),
    onSeekBackward: () =>
      seekToAbsoluteRef.current(Math.max(0, absoluteCurrentTime - 10)),
    onSeekForward: () => seekToAbsoluteRef.current(absoluteCurrentTime + 10),
  });

  useEffect(() => {
    if (!error) return;
    scrubberBufferSeekTargetRef.current = null;
    setOptimisticAbsoluteSeconds(null);
  }, [error]);

  useEffect(() => {
    if (optimisticAbsoluteSeconds === null) return;
    if (Math.abs(absoluteCurrentTime - optimisticAbsoluteSeconds) < 1.5) {
      setOptimisticAbsoluteSeconds(null);
    }
  }, [absoluteCurrentTime, optimisticAbsoluteSeconds]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPartyGuest || partyDialogOpen || chapterMenuOpen || e.defaultPrevented) return;
      const target = e.target as HTMLElement;
      if (
        target.tagName === "BUTTON" ||
        target.tagName === "A" ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      ) {
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        seekToAbsoluteRef.current(
          (optimisticAbsoluteSeconds ?? absoluteCurrentTime) + 10,
        );
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekToAbsoluteRef.current(
          Math.max(0, (optimisticAbsoluteSeconds ?? absoluteCurrentTime) - 10),
        );
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [togglePlay, absoluteCurrentTime, optimisticAbsoluteSeconds, chapterMenuOpen, partyDialogOpen, isPartyGuest]);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen();
    } else {
      document.exitFullscreen();
    }
  };

  const handleScrubCommit = (value: number) => {
    setScrubPreview(null);
    setTimelineHoverPercent(null);
    seekToPercent(value);
  };

  const scrubPercentAtPointer = (event: PointerEvent<HTMLInputElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    return width > 0 ? Math.max(0, Math.min(100, ((event.clientX - left) / width) * 100)) : 0;
  };

  const handleScrubPointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (!totalDurationSeconds || event.button !== 0 || scrubPointerIdRef.current !== null) return;
    // Own pointer gestures so a mouse or touch release can only seek once.
    event.preventDefault();
    scrubPointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus({ preventScroll: true });
    setScrubPreview(scrubPercentAtPointer(event));
    revealControls(false);
  };

  const handleScrubPointerMove = (event: PointerEvent<HTMLInputElement>) => {
    if (scrubPointerIdRef.current === event.pointerId) {
      setScrubPreview(scrubPercentAtPointer(event));
    } else if (scrubPointerIdRef.current === null && event.pointerType !== "touch") {
      setTimelineHoverPercent(scrubPercentAtPointer(event));
    }
  };

  const handleScrubPointerUp = (event: PointerEvent<HTMLInputElement>) => {
    if (scrubPointerIdRef.current !== event.pointerId) return;
    scrubPointerIdRef.current = null;
    handleScrubCommit(scrubPercentAtPointer(event));
  };

  const handleScrubPointerCancel = (event: PointerEvent<HTMLInputElement>) => {
    if (scrubPointerIdRef.current !== event.pointerId) return;
    scrubPointerIdRef.current = null;
    setScrubPreview(null);
    setTimelineHoverPercent(null);
    revealControls(true);
  };

  if (!fileId || Number.isNaN(fileId)) {
    if (!isClient) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-black">
          <Loader2 className="h-9 w-9 animate-spin text-primary" />
        </div>
      );
    }

    return (
      <div className="fixed inset-0 flex items-center justify-center bg-black">
        <div className="text-center">
          <p className="mb-4 text-muted-foreground">Invalid playback URL</p>
          <Button asChild>
            <Link href={routes.home()}>Go Home</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-watch-player=""
      className="fixed inset-0 z-50 isolate bg-black"
      onPointerMove={() => revealControls(true)}
      onPointerDown={() => revealControls(true)}
    >
      <div data-watch-video-stage="" className="absolute inset-0 z-0">
        <PlaybackPosterBackdrop previewUrl={previewUrl} posterUrl={posterUrl} visible={showPosterBackdrop} />
        <video
          ref={attachVideoA}
          className={cn(
            "media-subtitles absolute inset-0 z-[2] h-full w-full",
            videoDisplayModeClass(videoDisplayMode),
            activeVideoSlot !== "a" && "pointer-events-none opacity-0",
          )}
          controls={false}
          disableRemotePlayback={inParty}
          playsInline
          preload={streamInfo ? "auto" : "metadata"}
          onClick={togglePlay}
        />
        <video
          ref={attachStagingVideo}
          aria-hidden={activeVideoSlot !== "b"}
          className={cn(
            "media-subtitles absolute inset-0 z-[2] h-full w-full",
            videoDisplayModeClass(videoDisplayMode),
            activeVideoSlot !== "b" && "pointer-events-none opacity-0",
          )}
          controls={false}
          disableRemotePlayback={inParty}
          playsInline
          preload="auto"
          onClick={togglePlay}
        />
      </div>
      {activeSubtitle !== null && activeVtt && (
        <WebSubtitleCueOverlay
          videoRef={videoRef}
          vtt={activeVtt}
          getPlaybackSeconds={getSubtitlePlaybackSeconds}
          syncDelaySeconds={subtitleSync.offsetSeconds}
          streamEpoch={streamGeneration}
          hidden={hidePlaybackSubtitles}
        />
      )}

      {subtitleError && (
        <SubtitleLoadNotice
          message={subtitleError}
          onDismiss={clearSubtitleError}
          className="absolute bottom-28 left-1/2 z-30 w-[min(24rem,calc(100%-2rem))] -translate-x-1/2"
        />
      )}

      {showInitialLoading && (
        <PlaybackStartupOverlay
          preparing={isPreparing}
          buffering={bufferingMidPlayback}
          hlsQuality={usingHlsPlayback ? (playbackStream.hlsQuality ?? quality) : undefined}
        />
      )}

      {showBufferingBar && <div className="watch-buffering-bar" aria-hidden="true" />}

      {!isPartyGuest && <PlaybackSkipPrompt
        marker={activeSkipMarker}
        onSkip={(marker) => seekToAbsolute(playbackMarkerSkipTargetSeconds(marker, totalDurationSeconds))}
        raised={showControls}
        besideNextEpisode={Boolean(countdown && countdownLabel)}
        faded={skipPromptFaded}
      />}

      {!inParty && countdown && countdownLabel && (
        <NextEpisodeCountdownOverlay
          countdown={countdown}
          label={countdownLabel}
          seriesTitle={mediaDetail?.title}
          fallbackArt={mediaDetail?.fanartBackdropPath ?? mediaDetail?.backdropPath ?? mediaDetail?.posterPath}
          onCancel={() => {
            cancelCountdown();
          }}
          onPlayNow={playNextEpisodeNow}
        />
      )}

      {error && (
        <div
          data-watch-error=""
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/80 px-4"
        >
          <div className="pointer-events-auto flex flex-col items-center gap-3 text-center">
            <p role="alert" className="mb-1 text-red-400">{error}</p>
            {error === HLS_STARTUP_TIMEOUT_MESSAGE && (
              <Button
                onClick={() => requestStreamRestartAt(lastStableAbsoluteSecondsRef.current)}
              >
                Retry
              </Button>
            )}
            {quality !== "original" && (
              <Button onClick={() => changeQuality("original")}>Try Original</Button>
            )}
            {transcodingEnabled &&
              resolveFallbackQuality(
                quality,
                availableQualities,
                playbackStream.hlsQuality,
                sourceHeight,
                sourceWidth,
              ) && (
                <Button
                  onClick={() => {
                    const next = resolveFallbackQuality(
                      quality,
                      availableQualities,
                      playbackStream.hlsQuality,
                      sourceHeight,
                      sourceWidth,
                    );
                    if (next) changeQuality(next);
                  }}
                >
                  Try{" "}
                  {qualityLabel(
                    resolveFallbackQuality(
                      quality,
                      availableQualities,
                      playbackStream.hlsQuality,
                      sourceHeight,
                      sourceWidth,
                    )!,
                    sourceHeight,
                    sourceWidth,
                  )}
                </Button>
              )}
          </div>
        </div>
      )}

      <div
        className={cn(
          "watch-controls-overlay absolute inset-0 z-20 flex flex-col justify-between",
          (showControls || error) && "watch-controls-visible",
        )}
        onClick={handleControlsBackdropClick}
      >
        <div className="watch-chrome-top px-4 pb-12 pt-4 sm:px-6 sm:pt-5">
          <div className="mx-auto flex max-w-7xl items-center gap-3">
            <WatchControlHint
              label={isPartyGuest ? "Leave party" : mediaId ? "Back to details" : "Back home"}
              placement="below"
            >
              <Button
                variant="ghost"
                size="icon"
                className="watch-control-btn shrink-0"
                asChild
              >
                <Link
                  href={mediaId ? routes.media(parseInt(mediaId, 10)) : routes.home()}
                  aria-label={isPartyGuest ? "Leave party" : mediaId ? "Back to details" : "Back home"}
                >
                  <ArrowLeft className="h-5 w-5" />
                </Link>
              </Button>
            </WatchControlHint>
            <div className="min-w-0 flex-1">
              <p className="watch-title truncate text-base sm:text-lg">
                {title}
              </p>
              <p className="watch-meta mt-0.5 truncate">
                {isPartyGuest
                  ? "Watch party · " + (guestStatus === "connected" ? "Host controls playback" :
                    guestStatus === "ended" ? "Party ended" : "Reconnecting")
                  : <>
                    {qualityLabel(quality, streamInfo?.height ?? null, streamInfo?.width ?? null)}
                    {formatDynamicRangeChromeSuffix(streamInfo?.dynamicRange)}
                    {activeSubtitle !== null && " · Subtitles on"}
                  </>}
              </p>
            </div>
            {!isPartyGuest && (party.host || (streamInfo && !error && playbackHasBegun)) && (
              <WatchControlHint label="Watch party" placement="below">
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn("watch-control-btn shrink-0", party.host && "border-primary/70 bg-primary/15 text-white")}
                  onClick={() => setPartyDialogOpen(true)}
                  aria-label="Watch party"
                  aria-description={party.guestCountLabel ? `${party.guestCountLabel} connected` : undefined}
                  aria-haspopup="dialog"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  {party.host && party.guestCountLabel ? (
                    <span>{party.guestCountLabel}</span>
                  ) : (
                    <span className="hidden sm:inline">{party.host ? "Hosting party" : "Watch party"}</span>
                  )}
                </Button>
              </WatchControlHint>
            )}
            <WatchControlHint label="Details" placement="below">
              <Button
                variant="ghost"
                size="sm"
                className="watch-control-btn shrink-0"
                onClick={() => {
                  setDetailsOpen(true);
                  setSubtitleMenuOpen(false);
                  setQualityMenuOpen(false);
                  setVolumeMenuOpen(false);
                }}
                aria-label="Details"
              >
                <Info className="h-4 w-4" />
                <span className="hidden sm:inline">Details</span>
              </Button>
            </WatchControlHint>
          </div>
        </div>

        {!isPartyGuest && showControls && !isPlaying && playbackHasBegun && !error && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <WatchControlHint label="Play">
              <Button
                variant="ghost"
                size="icon"
                className="watch-control-btn watch-control-btn--play pointer-events-auto h-16 w-16"
                onClick={togglePlay}
                aria-label="Play"
              >
                <Play className="ml-0.5 h-9 w-9 fill-current" />
              </Button>
            </WatchControlHint>
          </div>
        )}

        <div className="watch-chrome-bottom px-4 pb-4 pt-16 sm:px-6 sm:pb-5">
          <div className="mx-auto max-w-7xl">
            {canOpenChapters && (
              <button
                ref={chaptersButtonRef}
                type="button"
                className="watch-chapters-trigger"
                aria-label="Chapters"
                aria-haspopup="dialog"
                aria-expanded={chapterMenuOpen}
                onClick={() => {
                  setSubtitleMenuOpen(false);
                  setSubtitleAppearanceOpen(false);
                  setQualityMenuOpen(false);
                  setVolumeMenuOpen(false);
                  setChapterMenuOpen(true);
                }}
              >
                <ListVideo className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                <span>Chapters</span>
                {currentChapter && <span className="watch-chapters-trigger-title">{currentChapter.title}</span>}
              </button>
            )}
            <div className="group/watch-scrub relative mb-3.5 flex items-center gap-3.5 overflow-visible sm:mb-4">
              <div className="relative flex-1 overflow-visible">
                {showTimelinePreview && timelinePreviewMs !== null && (
                  <SeekPreviewTooltip
                    percent={timelinePreviewPercent ?? 0}
                    timeMs={timelinePreviewMs}
                    chapterTitle={chapters[activeWatchChapterIndex(chapters, timelinePreviewMs)]?.title}
                    cue={lookupCue(timelinePreviewMs)}
                    spriteUrl={thumbnails?.spriteUrl ?? null}
                  />
                )}
                <div className="relative h-6">
                <div className="watch-scrub-track absolute inset-x-0 top-1/2 -translate-y-1/2">
                  {bufferedRanges.map((range, index) => {
                    const left = toTimelinePercent(range.start);
                    const width = scrubberBufferDisplayWidthPercent({
                      startSeconds: range.start,
                      endSeconds: range.end,
                      durationSeconds: totalDurationSeconds,
                    });
                    if (width <= 0) return null;
                    return (
                      <div
                        key={index}
                        className="watch-scrub-buffer"
                        style={{ left: `${left}%`, width: `${width}%` }}
                      />
                    );
                  })}
                  <div
                    className={cn(
                      "watch-scrub-progress",
                      displayedProgress >= 99.5 ? "rounded-full" : "rounded-l-full",
                      !isOptimisticScrub && "transition-[width] duration-150",
                    )}
                    style={{ width: `${displayedProgress}%` }}
                  />
                  <PlaybackMarkerSpans markers={playbackMarkers} durationMs={absoluteDurationMs} />
                  <WatchChapterMarkers chapters={chapters} durationMs={absoluteDurationMs} activeIndex={currentChapterIndex} />
                  <div
                    className="watch-scrub-playhead"
                    style={{ left: `${Math.min(100, Math.max(0, displayedProgress))}%` }}
                  />
                  {timelineHoverPercent !== null && scrubPreview === null && (
                    <div
                      className="watch-scrub-playhead watch-scrub-hover-playhead"
                      style={{ left: `${Math.min(100, Math.max(0, timelineHoverPercent))}%` }}
                    />
                  )}
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={0.1}
                  value={displayedProgress}
                  disabled={!totalDurationSeconds || isPartyGuest}
                  onChange={(e) => {
                    // The native slider still handles keyboard and assistive input.
                    if (scrubPointerIdRef.current === null) handleScrubCommit(e.currentTarget.valueAsNumber);
                  }}
                  onPointerDown={handleScrubPointerDown}
                  onPointerMove={handleScrubPointerMove}
                  onPointerLeave={() => setTimelineHoverPercent(null)}
                  onPointerUp={handleScrubPointerUp}
                  onPointerCancel={handleScrubPointerCancel}
                  onLostPointerCapture={handleScrubPointerCancel}
                  aria-label="Progress"
                  aria-valuetext={formatDuration(displayedAbsoluteTime * 1000)}
                  className="range-signal range-signal-overlay absolute inset-x-0 top-1/2 z-[3] w-full -translate-y-1/2 touch-none cursor-pointer appearance-none bg-transparent"
                />
                </div>
              </div>
              <span className="watch-scrub-time hidden shrink-0 font-mono tabular-nums sm:inline">
                {formatDuration(displayedAbsoluteTime * 1000)}
                {totalDurationSeconds > 0 && (
                  <>
                    <span className="text-white/40"> / </span>
                    {formatDuration(totalDurationSeconds * 1000)}
                  </>
                )}
              </span>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="flex items-center gap-1 sm:gap-2">
                {!isPartyGuest && <>
                <WatchControlHint label="Back 10 seconds">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="watch-control-btn"
                    onClick={() => skipRelative(-10)}
                    aria-label="Back 10 seconds"
                  >
                    <TvWatchIcon icon="back" seconds={10} className="h-6 w-6" />
                  </Button>
                </WatchControlHint>
                <WatchControlHint label={isPlaying ? "Pause" : "Play"}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="watch-control-btn watch-control-btn--play"
                    onClick={togglePlay}
                    aria-label={isPlaying ? "Pause" : "Play"}
                  >
                    {isPlaying ? (
                      <Pause className="h-5 w-5" />
                    ) : (
                      <Play className="h-5 w-5 fill-current" />
                    )}
                  </Button>
                </WatchControlHint>
                <WatchControlHint label="Forward 30 seconds">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="watch-control-btn"
                    onClick={() => skipRelative(30)}
                    aria-label="Forward 30 seconds"
                  >
                    <TvWatchIcon icon="forward" seconds={30} className="h-6 w-6" />
                  </Button>
                </WatchControlHint>
                </>}

                <span className="watch-scrub-time ml-1 min-w-[4.5rem] font-mono tabular-nums sm:hidden">
                  {formatDuration(displayedAbsoluteTime * 1000)}
                </span>

                <div
                  className="relative hidden h-10 items-center sm:flex"
                  onMouseEnter={() => setVolumeMenuOpen(true)}
                  onMouseLeave={() => setVolumeMenuOpen(false)}
                >
                  <WatchControlHint label={muted || volume === 0 ? "Unmute" : "Mute"}>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="watch-control-btn"
                      onClick={toggleMute}
                      aria-label={muted || volume === 0 ? "Unmute" : "Mute"}
                    >
                      {muted || volume === 0 ? (
                        <VolumeX className="h-5 w-5" />
                      ) : volume < 0.5 ? (
                        <Volume1 className="h-5 w-5" />
                      ) : (
                        <Volume2 className="h-5 w-5" />
                      )}
                    </Button>
                  </WatchControlHint>
                  <div
                    className={cn(
                      "flex h-10 items-center overflow-x-clip transition-[max-width,opacity,margin] duration-200",
                      volumeMenuOpen
                        ? "ml-1 max-w-24 opacity-100"
                        : "pointer-events-none max-w-0 opacity-0",
                    )}
                  >
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={muted ? 0 : Math.round(volume * 100)}
                      onChange={(e) =>
                        setVolumeLevel(parseFloat(e.target.value) / 100)
                      }
                      aria-label="Volume"
                      className="range-signal range-signal-volume w-24 shrink-0 cursor-pointer appearance-none accent-primary"
                    />
                  </div>
                </div>

                <div className="relative sm:hidden">
                  <WatchControlHint label={muted || volume === 0 ? "Unmute" : "Volume"}>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="watch-control-btn"
                      onClick={() => setVolumeMenuOpen((open) => !open)}
                      aria-label={muted || volume === 0 ? "Unmute" : "Volume"}
                    >
                      {muted || volume === 0 ? (
                        <VolumeX className="h-5 w-5" />
                      ) : volume < 0.5 ? (
                        <Volume1 className="h-5 w-5" />
                      ) : (
                        <Volume2 className="h-5 w-5" />
                      )}
                    </Button>
                  </WatchControlHint>
                  {volumeMenuOpen && (
                    <div className="watch-menu-panel absolute bottom-full left-0 z-50 mb-2.5 p-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={muted ? 0 : Math.round(volume * 100)}
                        onChange={(e) =>
                          setVolumeLevel(parseFloat(e.target.value) / 100)
                        }
                        aria-label="Volume"
                        className="range-signal range-signal-volume w-28 cursor-pointer appearance-none accent-primary"
                      />
                      <button
                        type="button"
                        className="watch-menu-item watch-menu-muted mt-2 px-2 py-1 text-xs"
                        onClick={() => {
                          toggleMute();
                          setVolumeMenuOpen(false);
                        }}
                      >
                        {muted || volume === 0 ? "Unmute" : "Mute"}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-1 sm:w-auto sm:flex-nowrap sm:justify-start">
                <VideoDisplayModeButton
                  mode={videoDisplayMode}
                  onCycle={cycleVideoDisplayModeSetting}
                />

                {hasAlternateAudio && (
                  <div className="relative">
                    <WatchControlHint
                      label={
                        activeAudioTrack
                          ? `Audio: ${formatAudioTrackLanguage(activeAudioTrack)}`
                          : "Audio"
                      }
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className={cn(
                          "watch-control-btn",
                          activeAudioTrack &&
                            defaultAudioTrack &&
                            activeAudioTrack.index !== defaultAudioTrack.index &&
                            "border-primary/70 bg-primary/15 text-white",
                        )}
                        onClick={() => {
                          setAudioMenuOpen((open) => !open);
                          setSubtitleMenuOpen(false);
                          setSubtitleAppearanceOpen(false);
                          setQualityMenuOpen(false);
                          setVolumeMenuOpen(false);
                        }}
                        disabled={!canSwitchAudio}
                        aria-label={
                          activeAudioTrack
                            ? `Audio: ${formatAudioTrackLanguage(activeAudioTrack)}`
                            : "Audio tracks"
                        }
                      >
                        <AudioLines className="h-4 w-4" />
                      </Button>
                    </WatchControlHint>
                    {audioMenuOpen && (
                      <div className="watch-menu-panel absolute bottom-full right-0 z-50 mb-2.5 min-w-64 max-w-[min(90vw,22rem)] p-1.5">
                        {audioTracks.map((track) => {
                          const selected = activeAudioTrack?.index === track.index;
                          const role = audioTrackRole(track);
                          return (
                            <button
                              key={track.index}
                              type="button"
                              className="watch-menu-item flex w-full items-center justify-between gap-3 text-left"
                              data-active={selected ? "true" : undefined}
                              disabled={!canSwitchAudio}
                              onClick={() => changeAudioTrack(track.index)}
                            >
                              <span className="min-w-0">
                                <span className="block truncate">
                                  {formatAudioTrackLanguage(track)}
                                </span>
                                <span className="watch-menu-muted block text-xs">
                                  {[formatAudioTrackDetail(track), role]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              </span>
                              {selected ? (
                                <span className="shrink-0 text-xs text-primary" aria-hidden="true">
                                  ✓
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                        {!canSwitchAudio ? (
                          <p className="watch-menu-muted px-3 py-1.5 text-xs">
                            Enable transcoding to switch between audio tracks.
                          </p>
                        ) : null}
                      </div>
                    )}
                  </div>
                )}

                <div className="relative">
                  <WatchControlHint
                    label={activeSubtitle !== null ? "Subtitles on" : "Subtitles"}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className={cn(
                        "watch-control-btn",
                        activeSubtitle !== null && "border-primary/70 bg-primary/15 text-white",
                      )}
                      onClick={() => {
                        const opening = !subtitleMenuOpen;
                        setSubtitleMenuOpen(opening);
                        if (!opening) setSubtitleAppearanceOpen(false);
                        setQualityMenuOpen(false);
                        setAudioMenuOpen(false);
                        setVolumeMenuOpen(false);
                      }}
                      aria-label={activeSubtitle !== null ? "Subtitles on" : "Subtitles"}
                    >
                      <Subtitles className="h-4 w-4" />
                    </Button>
                  </WatchControlHint>
                  {subtitleMenuOpen && (
                    <div className="watch-menu-panel absolute bottom-full right-0 z-50 mb-2.5 p-1.5">
                      {subtitleAppearanceOpen ? (
                        <DesktopSubtitleAppearancePanel
                          onBack={() => setSubtitleAppearanceOpen(false)}
                        />
                      ) : (
                        <div className="min-w-72 max-w-[min(90vw,22rem)]">
                          {subtitleListError ? (
                            <p className="px-3 py-1.5 text-sm text-red-400">{subtitleListError}</p>
                          ) : subtitles.length === 0 ? (
                            <p className="watch-menu-muted px-3 py-1.5 text-sm">
                              None available
                            </p>
                          ) : (
                            <button
                              className="watch-menu-item"
                              data-active={activeSubtitle === null ? "true" : undefined}
                              onClick={() => selectSubtitle(null)}
                            >
                              Off
                            </button>
                          )}
                          {subtitles.map((sub) => (
                            <div key={sub.id} className="watch-menu-row">
                              <button
                                className="watch-menu-item break-words text-left"
                                data-active={activeSubtitle === sub.id ? "true" : undefined}
                                disabled={sub.kind === "bitmap" && !transcodingEnabled}
                                onClick={() => selectSubtitle(sub.id)}
                              >
                                {formatSubtitleLabel(sub)}
                                {sub.kind === "bitmap" ? " · Bitmap" : sub.styled ? " · Styled" : ""}
                              </button>
                              {isOnlineSubtitleSource(sub.source) && (
                                <button
                                  type="button"
                                  className="watch-menu-remove"
                                  onClick={() => {
                                    void removeSubtitleTrack(sub.id);
                                  }}
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          ))}
                          {subtitleSync.enabled ? (
                            activeSubtitleTrack?.kind === "bitmap" ? (
                              <p className="watch-menu-muted px-3 py-1.5 text-xs">
                                Bitmap subtitles are timed by the stream and cannot be shifted here.
                              </p>
                            ) : (
                              <SubtitleSyncControls
                                enabled
                                offsetSeconds={subtitleSync.offsetSeconds}
                                onAdjust={subtitleSync.adjust}
                                onReset={subtitleSync.reset}
                              />
                            )
                          ) : null}
                          <div className="watch-menu-divider" />
                          <button
                            className="watch-menu-item"
                            onClick={() => setSubtitleAppearanceOpen(true)}
                          >
                            Customize appearance…
                          </button>
                          <div className="watch-menu-divider" />
                          <button
                            className="watch-menu-item text-primary"
                            onClick={() => {
                              setSubtitleMenuOpen(false);
                              setSubtitleSearchOpen(true);
                            }}
                          >
                            Search online…
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="relative">
                  <WatchControlHint
                    label={`Quality: ${qualityLabel(quality, sourceHeight, sourceWidth)}`}
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      className="watch-control-btn"
                      onClick={() => {
                        setQualityMenuOpen((open) => !open);
                        setSubtitleMenuOpen(false);
                        setSubtitleAppearanceOpen(false);
                        setAudioMenuOpen(false);
                        setVolumeMenuOpen(false);
                      }}
                      disabled={!transcodingEnabled && quality === "original"}
                      aria-label={`Quality: ${qualityLabel(quality, sourceHeight, sourceWidth)}`}
                    >
                      <Settings2 className="h-4 w-4" />
                      <span className="hidden sm:inline">
                        {qualityLabel(quality, sourceHeight, sourceWidth)}
                      </span>
                    </Button>
                  </WatchControlHint>
                  {qualityMenuOpen && (
                    <div className="watch-menu-panel absolute bottom-full right-0 z-50 mb-2.5 min-w-40 p-1.5">
                      {availableQualities.map((option) => (
                        <button
                          key={option}
                          className="watch-menu-item"
                          data-active={quality === option ? "true" : undefined}
                          disabled={option !== "original" && !transcodingEnabled}
                          onClick={() => changeQuality(option)}
                        >
                          {qualityLabel(option, sourceHeight, sourceWidth)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {!inParty && <>
                <CastButton onCast={handleCast} className="watch-control-btn" />

                <AirPlayButton
                  videoRef={videoRef}
                  slot={activeVideoSlot}
                  className="watch-control-btn"
                />

                <TvCastButton onCast={handleTvCast} className="watch-control-btn" />
                </>}

                <WatchControlHint label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="watch-control-btn"
                    onClick={toggleFullscreen}
                    aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                  >
                    {isFullscreen ? (
                      <Minimize className="h-5 w-5" />
                    ) : (
                      <Maximize className="h-5 w-5" />
                    )}
                  </Button>
                </WatchControlHint>
              </div>
            </div>
          </div>
        </div>
      </div>

      {!isPartyGuest && (
        <WatchPartyDialog
          playerRef={containerRef}
          open={partyDialogOpen}
          onOpenChange={setPartyDialogOpen}
          party={party}
          onStart={() => {
            setPlaybackRequested(false);
            void party.start(type, fileId);
          }}
        />
      )}

      {isPartyGuest && (guestStatus !== "connected" || !guestRoom?.snapshot.playing || guestNeedsPlay) && (
        <div className={cn(
          "pointer-events-none absolute inset-x-4 z-30 flex justify-center text-center",
          guestStatus === "ended" ? "inset-y-0 items-center" : "top-24",
        )}>
          <div role="status" className="pointer-events-auto max-w-sm rounded-xl border border-white/15 bg-black/85 px-4 py-3 text-sm text-white">
            {guestStatus === "ended" ? (
              <>
                <p className="mb-3">This watch party has ended.</p>
                <Button asChild><Link href={backHref}>Leave party</Link></Button>
              </>
            ) : guestStatus === "reconnecting" ? "Reconnecting to the watch party…"
              : !guestRoom?.snapshot.playing ? "Waiting for the host to play."
              : <Button onClick={() => playAsGuest(true)}>Play to join the host</Button>}
          </div>
        </div>
      )}

      {chapterMenuOpen && canOpenChapters && (
        <WatchChaptersPanel
          chapters={chapters}
          activeIndex={currentChapterIndex}
          onClose={() => setChapterMenuOpen(false)}
          restoreFocus={() => chaptersButtonRef.current?.focus({ preventScroll: true })}
          onSelect={(chapter) => {
            setScrubPreview(null);
            seekToAbsolute(chapter.startMs / 1000);
            setChapterMenuOpen(false);
          }}
          lookupCue={lookupCue}
          spriteUrl={thumbnails?.spriteUrl ?? null}
        />
      )}

      <FileDetailsDialog
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        streamInfo={streamInfo}
        title={title}
        mediaId={
          mediaId && !Number.isNaN(parseInt(mediaId, 10))
            ? parseInt(mediaId, 10)
            : null
        }
        playbackQuality={quality}
      />

      <SubtitleSearchDialog
        open={subtitleSearchOpen}
        defaultLanguage={profileDefaultLanguage}
        onClose={() => setSubtitleSearchOpen(false)}
        fileId={fileId}
        type={type === "movie" ? "movie" : "episode"}
        opensubtitlesConfigured={opensubtitlesConfigured}
        wyzieConfigured={wyzieConfigured}
        onDownloaded={(track) => {
          selectSubtitle(track.id);
          void refreshSubtitles(track);
        }}
      />
    </div>
  );
}
