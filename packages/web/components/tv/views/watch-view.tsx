"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWatchRouteParams } from "@/lib/use-route-params";
import { useIsClient } from "@/lib/use-browser-pathname";
import type Hls from "hls.js";
import { AudioLines, Captions, Loader2, Search } from "lucide-react";
import type { MediaChapter } from "@media-app/shared";
import { api, type StreamInfo, type StreamQuality } from "@/lib/api";
import { routes } from "@/lib/routes";
import {
  buildPlaybackTitle,
  peekWatchPlaybackTitle,
  getScrubberBufferedRanges,
  scrubberBufferDisplayWidthPercent,
  getVideoSeekableEnd,
  getContiguousBufferedAhead,
  readAbsoluteScrubberBufferedRanges,
  resolveScrubberDurationMs,
  isSpuriousHlsEnded,
  resolveSpuriousRecovery,
  type SpuriousRecoveryState,
  SPURIOUS_RECOVERY_PROGRESS_SECONDS,
  PROGRESS_SAVE_MS,
  getPlaybackRestartSeconds,
  nextStableAbsoluteSeconds,
  resolveSavedProgressPositionMs,
  recordMidPlaybackRebuffer,
  resolvePlaybackStartSeconds,
  registerStreamRestartTarget,
  consumeStreamRestartTarget,
  resolveSkipTargetAbsoluteSeconds,
  shouldClearOptimisticSeek,
  getPlaybackAbsoluteSeconds,
  resolveWatchSessionQuality,
  resolvePlaybackStream,
  isNativeTvDirectAudioTrack,
  preferredNativeTvDirectAudioTrack,
  posterPathForWatchItem,
  previewPathForWatchItem,
  updateNativeMidBufferWatchdog,
  shouldFailThroughContinuousMidBuffer,
  NEXT_EPISODE_COUNTDOWN_SECONDS,
  type PlaybackMediaDetail,
} from "@/lib/playback-utils";
import { destroyHlsInstance, loadHls, catchUpHlsPlayback, recoverHlsPlaybackAtPlaylistEnd, startWebPlayback, attachQualityHandoffPoller } from "@/lib/playback-engine";
import { notifyWebPlaybackSourceReady, peekPreparedSubtitleVtt, prepareWebSubtitleVtt } from "@/lib/web-subtitle-attach";
import { detectClientCapabilities } from "@/lib/client-capabilities";
import {
  reportPlaybackBufferAhead,
  reportServerUnreachable,
  shouldShowServerOutage,
} from "@/lib/server-connection";
import { usePlaybackVisibility } from "@/lib/use-playback-visibility";
import { usePlaybackActivity } from "@/lib/use-playback-activity";
import { usePlaybackPresence } from "@/lib/use-playback-presence";
import { useVideoPlaybackEvents } from "@/lib/use-video-playback-events";
import { useSubtitleTracks } from "@/lib/use-subtitle-tracks";
import { resolveWebSubtitlePlaybackSeconds } from "@/lib/subtitle-timeline";
import { WebSubtitleCueOverlay } from "@/components/web-subtitle-cue-overlay";
import { SubtitleSyncControls, useSubtitleSync } from "@/components/subtitle-sync-controls";
import { SubtitleLoadNotice } from "@/components/subtitle-load-notice";
import {
  embeddedBitmapSubtitleOrdinal,
  formatSubtitleLabel,
  resolveBitmapSubtitleRoute,
  isOnlineSubtitleSource,
  qualityLabel,
  resolveFallbackQuality,
  shouldScheduleWatchChromeHide,
  subtitleTrackCode,
  subtitleTrackDetail,
  subtitleTrackTitle,
  WATCH_CONTROLS_IDLE_MS,
  type SubtitleTrack,
} from "@/lib/watch-helpers";
import {
  audioTrackCode,
  audioTrackRole,
  findPreferredLanguageAudioTrack,
  formatAudioTrackDetail,
  formatAudioTrackLanguage,
  formatAudioTrackShortLabel,
} from "@/lib/audio-tracks";
import { persistPlaybackQuality } from "@/lib/quality-selection-storage";
import { isHlsVideoCopySupported, needsHdrToneMap } from "@media-app/shared";
import { SubtitleSearchDialog } from "@/components/subtitle-search-dialog";
import {
  TvSubtitleAppearancePanel,
  TvSubtitleAppearancePreview,
} from "@/components/subtitle-style-settings";
import { NextEpisodeCountdownOverlay } from "@/components/next-episode-countdown";
import { PlaybackPosterBackdrop } from "@/components/playback-poster-backdrop";
import { PlaybackStartupOverlay } from "@/components/playback-startup-overlay";
import { WatchSkipFeedbackBadge } from "@/components/watch-skip-feedback";
import { TvWatchHoldScrub } from "@/components/tv/tv-watch-hold-scrub";
import { TvWatchIcon } from "@/components/tv/tv-watch-icon";
import { SeekPreviewTooltip } from "@/components/seek-preview-tooltip";
import { WatchChapterMarkers, WatchChaptersPanel } from "@/components/watch-chapters";
import { activeWatchChapterIndex } from "@/lib/watch-chapters";
import { TvFocusButton } from "@/components/tv/tv-focus-link";
import {
  TvSubtitleTrackRow,
  TvWatchDrawer,
  type TvWatchDrawerTab,
  TvWatchMenuList,
  TvWatchOption,
} from "@/components/tv/tv-watch-settings-menu";
import { focusFirstWatchMenuItem, focusTvItem } from "@/lib/tv-focus";
import { collapseSubtitleTrackActions } from "@/lib/tv-subtitle-track-row";
import { needsTvSdUpscaleSoftening, tvImageUrl } from "@/lib/tv-image";
import { isTv4KClient } from "@/lib/tv-mode-detect";
import { cn, formatDuration, resolveWatchInitialResumeSeconds, START_FROM_BEGINNING_LABEL } from "@/lib/utils";
import { formatDynamicRangeChromeSuffix, type PlaybackMarker } from "@media-app/shared";
import { usePlaybackMarkers } from "@/lib/use-playback-markers";
import { activeIntroMarker, playbackMarkerSkipTargetSeconds, shouldFadeSkipIntroPrompt, tvIntroPromptChanged } from "@/lib/playback-markers";
import { PlaybackMarkerSpans } from "@/components/playback-marker-spans";
import { PlaybackSkipPrompt } from "@/components/playback-skip-prompt";
import { useOptionalProfiles } from "@/components/profile-provider";
import { useDocumentTitle } from "@/lib/use-document-title";
import {
  nativeTvPlayerAvailable,
  pauseNativePlayback,
  prepareNativeVideoOverlay,
  registerNativePlayerHandlers,
  registerWatchBackHandler,
  resumeNativePlayback,
  seekNativePlayback,
  selectNativeAudioTrack,
  selectNativeEmbeddedSubtitle,
  supportsNativeEmbeddedBitmapSubtitles,
  startNativePlayback,
  stopNativePlayback,
  setNativeVideoDisplayMode,
  syncNativePlaybackState,
  setNativeWebOverlayAlpha,
  raiseNativeWebOverlay,
  setAndroidWebVideoPlaying,
  toAbsoluteMediaUrl,
  applyNativeSubtitleTrack,
} from "@/lib/android-bridge";
import {
  applySubtitleStyles,
  readSubtitleStyles,
} from "@/lib/subtitle-styles";
import {
  hideWebSubtitleOverlay,
  shouldCloseWatchMenusOnRebuffer,
} from "@/lib/tv-watch-subtitles";
import {
  nativeWebOverlayAlpha,
  nativeWebOverlayShouldRaise,
  shouldExposeNativeVideoSurface,
  TV_WATCH_REMOTE_KEY_EVENT,
  getWatchPlayerFocusedItem,
  getWatchTransportFocusItems,
  isWatchTextInputKeyTarget,
  watchHiddenChromeArrowIntent,
  watchKeyTracksRelease,
  watchVisibleTransportArrowIntent,
  type WatchRemoteKeyboardEvent,
  type WatchRemoteKeyDetail,
} from "@/lib/tv-watch-remote";
import {
  isWatchBackKey,
  isWatchConfirmKey,
  nudgeScrubPreviewPercent,
  resolveNativePlaybackEpochState,
  resolveScrubCommitDecision,
  resolveTvSeekPlan,
  resolveWatchBackAction,
  watchChromeVerticalArrowIntent,
  watchMediaKeyIntent,
  watchScrubKeyIntent,
  watchSkipDeltaSeconds,
  accumulateWatchSkipFeedback,
  clampAbsoluteSeekSeconds,
  isWatchRemoteSkipArrowKey,
  WATCH_NATIVE_HLS_PAUSE_RESTART_MS,
  moveWatchTransportFocus,
  WATCH_SKIP_COALESCE_MS,
  WATCH_SKIP_FEEDBACK_MS,
  type WatchSkipFeedback,
} from "@/lib/tv-watch-player";
import { useMarkTvBootReadyWhen } from "@/components/tv/tv-boot-ready";
import { useServerConnectionState } from "@/components/tv/tv-server-connection";
import { prefetchWatchExitTarget, warmNextEpisodeArtwork } from "@/lib/prefetch-artwork";
import { useNextEpisodeCountdown } from "@/lib/use-next-episode-countdown";
import { useSeekThumbnails } from "@/lib/use-seek-thumbnails";
import { useWatchHoldScrub } from "@/lib/use-watch-hold-scrub";
import { VideoDisplayModeButton } from "@/components/video-display-mode-button";
import {
  cycleVideoDisplayMode,
  loadVideoDisplayMode,
  saveVideoDisplayMode,
  videoDisplayModeClass,
  type VideoDisplayMode,
} from "@/lib/video-display-mode";

function TvWatchScrubTrack({
  bufferedRanges,
  progress,
  previewPercent,
  bufferingMidPlayback,
  toTimelinePercent,
  durationSeconds,
  optimisticSeek,
  chapters = [],
  activeChapterIndex = -1,
  markers = [],
}: {
  bufferedRanges: Array<{ start: number; end: number }>;
  progress: number;
  previewPercent?: number | null;
  bufferingMidPlayback: boolean;
  toTimelinePercent: (seconds: number) => number;
  durationSeconds: number;
  optimisticSeek: boolean;
  chapters?: readonly MediaChapter[];
  activeChapterIndex?: number;
  markers?: readonly PlaybackMarker[];
}) {
  const progressClamped = Math.min(100, Math.max(0, progress));
  const previewClamped =
    previewPercent === null || previewPercent === undefined
      ? null
      : Math.min(100, Math.max(0, previewPercent));
  const bufferEndSeconds = bufferedRanges.reduce(
    (max, range) => Math.max(max, range.end),
    0,
  );
  const playheadSeconds = (progressClamped / 100) * Math.max(durationSeconds, 0);
  const aheadWidth = scrubberBufferDisplayWidthPercent({
    startSeconds: playheadSeconds,
    endSeconds: bufferEndSeconds,
    durationSeconds,
  });

  return (
    <div
      className={cn(
        "watch-scrub-track absolute inset-x-0 top-1/2 w-full -translate-y-1/2",
        bufferingMidPlayback && "watch-scrub-track--buffering",
      )}
    >
      {bufferedRanges.map((range, index) => {
        const left = toTimelinePercent(range.start);
        const width = scrubberBufferDisplayWidthPercent({
          startSeconds: range.start,
          endSeconds: range.end,
          durationSeconds,
        });
        if (width <= 0) return null;
        return (
          <div
            key={index}
            className={cn(
              "watch-scrub-buffer",
              bufferingMidPlayback && "watch-scrub-buffer--active",
            )}
            style={{ left: `${left}%`, width: `${width}%` }}
          />
        );
      })}
      {bufferingMidPlayback && aheadWidth > 0.3 && (
        <div
          className="watch-scrub-buffer-ahead"
          style={{ left: `${progressClamped}%`, width: `${aheadWidth}%` }}
          aria-hidden="true"
        />
      )}
      <div
        className={cn(
          "watch-scrub-progress",
          progressClamped >= 99.5 ? "rounded-full" : "rounded-l-full",
          !optimisticSeek && "transition-[width] duration-150",
          bufferingMidPlayback && "watch-scrub-progress--buffering",
        )}
        style={{ width: `${progressClamped}%` }}
      />
      <PlaybackMarkerSpans markers={markers} durationMs={durationSeconds * 1000} />
      <WatchChapterMarkers chapters={chapters} durationMs={durationSeconds * 1000} activeIndex={activeChapterIndex} />
      <div
        className={cn(
          "watch-scrub-playhead",
          bufferingMidPlayback && "watch-scrub-playhead--buffering",
        )}
        style={{ left: `${progressClamped}%` }}
      />
      {previewClamped !== null &&
        Math.abs(previewClamped - progressClamped) > 0.05 && (
          <div
            className="watch-scrub-playhead watch-scrub-hover-playhead"
            style={{ left: `${previewClamped}%` }}
          />
        )}
    </div>
  );
}

export function TvWatchView() {
  const isClient = useIsClient();
  const profileContext = useOptionalProfiles();
  const currentProfileId = profileContext?.currentProfile?.id ?? null;
  const profileDefaultLanguage = profileContext?.currentProfile?.defaultLanguage ?? null;
  const router = useRouter();
  const { type, fileId, mediaId, routeStartSeconds, fromStart } = useWatchRouteParams();
  const currentFileIdRef = useRef(fileId);
  const currentWatchTypeRef = useRef(type);
  currentFileIdRef.current = fileId;
  currentWatchTypeRef.current = type;
  const usesNativePlayer = nativeTvPlayerAvailable();
  const { snapshot: serverConnection } = useServerConnectionState();
  const connectionUnreachable = serverConnection.status === "unreachable";
  const serverOutageVisible = shouldShowServerOutage(serverConnection);

  const videoRef = useRef<HTMLVideoElement>(null);
  const playButtonRef = useRef<HTMLButtonElement>(null);
  const scrubButtonRef = useRef<HTMLButtonElement>(null);
  const focusSinkRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hlsStartOffsetRef = useRef(0);
  const progressInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const saveProgressRef = useRef<(completed?: boolean) => Promise<void>>(
    async () => {},
  );
  const playbackCompletedRef = useRef(false);
  const seekToAbsoluteRef = useRef<
    (seconds: number, options?: { revealControls?: boolean }) => void
  >(() => {});
  const usingHlsRef = useRef(false);
  const wasUsingHlsRef = useRef(false);
  const lastStableAbsoluteSecondsRef = useRef(0);
  const menuReturnFocusRef = useRef<HTMLElement | null>(null);
  const progressRef = useRef(0);
  const currentTimeRef = useRef(0);
  const nativeSubtitlesSyncedSessionRef = useRef(-1);
  const nativeSubtitleSyncGenerationRef = useRef(0);
  const nativeSubtitleTimingKeyRef = useRef<string | null>(null);
  const activeSubtitleRef = useRef<number | null>(null);
  const streamInfoRef = useRef<StreamInfo | null>(null);
  const titleRef = useRef("");
  const playbackFatalHandledRef = useRef(-1);
  const spuriousRecoveryStateRef = useRef<SpuriousRecoveryState>({
    attempts: 0,
    lastEndedAtMs: 0,
    anchorSeconds: 0,
  });
  const nativePlaySessionRef = useRef(0);
  const nativeAwaitingFreshEpochRef = useRef(false);
  const qualityHandoffRef = useRef(false);
  const qualityHandoffInFlightRef = useRef(false);
  const pendingHlsOffsetRef = useRef(0);
  const pendingUsingHlsRef = useRef(false);
  const pendingStopOutgoingStreamRef = useRef<{
    fileId: number;
    type: "movie" | "episode";
  } | null>(null);
  const nativePlaybackEpochRef = useRef(0);
  const videoARef = useRef<HTMLVideoElement | null>(null);
  const stagingVideoRef = useRef<HTMLVideoElement | null>(null);
  const [activeVideoSlot, setActiveVideoSlot] = useState<"a" | "b">("a");
  const activeVideoSlotRef = useRef<"a" | "b">("a");
  activeVideoSlotRef.current = activeVideoSlot;
  const currentPlaybackEpochRef = useRef(`${type}:${fileId}:${activeVideoSlot}`);
  currentPlaybackEpochRef.current = `${type}:${fileId}:${activeVideoSlot}`;
  const attachVideoA = useCallback((video: HTMLVideoElement | null) => {
    videoARef.current = video;
    if (activeVideoSlotRef.current === "a") videoRef.current = video;
  }, []);
  const attachStagingVideo = useCallback((video: HTMLVideoElement | null) => {
    stagingVideoRef.current = video;
    if (activeVideoSlotRef.current === "b") videoRef.current = video;
  }, []);
  const nativeErrorHandledSessionRef = useRef(0);
  const nativePlaybackFailedRef = useRef(false);
  const nativeWasPlayingRef = useRef(false);
  const nativeIsPlayingRef = useRef(false);
  const nativePausedAtRef = useRef<number | null>(null);
  const nativeHlsRecoveryAttemptsRef = useRef(0);
  const controlsRevealedAtRef = useRef<number | null>(null);
  const pendingRevealFocusRef = useRef<"play" | "scrub" | null>(null);
  const showControlsRef = useRef(true);
  const hideControlsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panelOpenRef = useRef(false);
  const nativePaintTimeRef = useRef(0);
  const nativePlayingPaintRef = useRef<boolean | null>(null);
  const nativeBufferingPaintRef = useRef<boolean | null>(null);
  const nativeMidBufferPaintRef = useRef<boolean | null>(null);
  const nativeMidBufferDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBufferedRangesKeyRef = useRef("");
  const scrubberBufferSeekRef = useRef<{
    targetSeconds: number;
    previousNativeEpoch?: number;
  } | null>(null);
  const playbackHasBegunRef = useRef(false);
  const midRebufferTimestampsRef = useRef<number[]>([]);
  const webMidBufferingRef = useRef(false);
  const nativeMidBufferStartedAtRef = useRef<number | null>(null);
  const lastNativeUserSeekAtRef = useRef<number | null>(null);
  /** Player-timeline buffered end. A scrub far past this restarts the transcode. */
  const nativeBufferedEndRef = useRef(0);
  const skipCoalesceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSkipTargetRef = useRef<number | null>(null);
  const optimisticAbsoluteSecondsRef = useRef<number | null>(null);

  const releaseWatchFocus = useCallback(() => {
    focusSinkRef.current?.focus({ preventScroll: true });
  }, []);

  const [quality, setQuality] = useState<StreamQuality>("original");
  const [hlsStartOffset, setHlsStartOffset] = useState(0);
  const pendingStreamStartRef = useRef<number | null>(null);
  const streamRestartTargetsRef = useRef<Map<number, number>>(new Map());
  const [sourceDurationMs, setSourceDurationMs] = useState(0);
  const [streamGeneration, setStreamGeneration] = useState(0);
  const [forceRemux, setForceRemux] = useState(false);
  const nativeRemuxFallbackRef = useRef(false);
  const [availableQualities, setAvailableQualities] = useState<StreamQuality[]>([
    "original",
    "480p",
    "720p",
    "1080p",
  ]);
  const [sourceHeight, setSourceHeight] = useState<number | null>(null);
  const [sourceWidth, setSourceWidth] = useState<number | null>(null);
  const [transcodingEnabled, setTranscodingEnabled] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [bufferingMidPlayback, setBufferingMidPlayback] = useState(false);
  const [bufferedRanges, setBufferedRanges] = useState<Array<{ start: number; end: number }>>(
    [],
  );
  const [showControls, setShowControls] = useState(true);
  const skipFeedbackRef = useRef<(WatchSkipFeedback & { nonce: number }) | null>(null);
  const [skipFeedback, setSkipFeedback] = useState<typeof skipFeedbackRef.current>(null);
  const { holdScrubPreview, holdScrubPreviewRef, beginHoldScrub, cancelHoldScrub, releaseHoldScrub } =
    useWatchHoldScrub();
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [optimisticAbsoluteSeconds, setOptimisticAbsoluteSeconds] = useState<number | null>(
    null,
  );
  const updateOptimisticSeek = useCallback((seconds: number | null) => {
    optimisticAbsoluteSecondsRef.current = seconds;
    setOptimisticAbsoluteSeconds(seconds);
  }, []);
  const clearPendingSkip = useCallback(() => {
    pendingSkipTargetRef.current = null;
    if (skipCoalesceTimerRef.current !== null) {
      clearTimeout(skipCoalesceTimerRef.current);
      skipCoalesceTimerRef.current = null;
    }
  }, []);
  const clearSkipFeedback = useCallback(() => {
    skipFeedbackRef.current = null;
    setSkipFeedback(null);
  }, []);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(
    () => peekWatchPlaybackTitle(type, fileId),
  );
  const [posterPath, setPosterPath] = useState<string | null>(null);
  const [boundWatchItemKey, setBoundWatchItemKey] = useState(
    () => `${type}:${fileId}`,
  );
  const [mediaDetail, setMediaDetail] = useState<PlaybackMediaDetail | null>(null);
  const [streamInfo, setStreamInfo] = useState<StreamInfo | null>(null);
  const { markers: playbackMarkers } = usePlaybackMarkers(type, fileId, streamInfo);
  const creditsMarker = playbackMarkers.find((marker) => marker.kind === "credits") ?? null;
  const playbackMarkersRef = useRef(playbackMarkers);
  playbackMarkersRef.current = playbackMarkers;
  const introPromptVisibleRef = useRef(false);
  const [initialResumeSeconds, setInitialResumeSeconds] = useState<number | null>(null);
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const [subtitleMenuOpen, setSubtitleMenuOpen] = useState(false);
  const [subtitleAppearanceOpen, setSubtitleAppearanceOpen] = useState(false);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false);
  const [subtitleSearchOpen, setSubtitleSearchOpen] = useState(false);
  const [selectedAudioTrackIndex, setSelectedAudioTrackIndex] = useState<number | null>(null);
  const [playbackAudioTrackIndex, setPlaybackAudioTrackIndex] = useState<number | null>(null);
  // Native in-session switches update the selected track without rebuilding the
  // stream, so keep the desired track in a ref for the next rebuild/fallback.
  const selectedAudioTrackIndexRef = useRef<number | null>(null);
  selectedAudioTrackIndexRef.current = selectedAudioTrackIndex;
  const [audioTrackError, setAudioTrackError] = useState<string | null>(null);
  const [audioRemuxRequired, setAudioRemuxRequired] = useState(false);
  const panelOpen =
    audioMenuOpen ||
    subtitleMenuOpen ||
    subtitleAppearanceOpen ||
    qualityMenuOpen ||
    chapterMenuOpen ||
    subtitleSearchOpen;
  const [playbackHasBegun, setPlaybackHasBegun] = useState(false);
  const [scrubPreview, setScrubPreview] = useState<number | null>(null);
  const scrubPreviewRef = useRef<number | null>(null);
  scrubPreviewRef.current = scrubPreview;
  const discardScrubPreview = useCallback(() => {
    scrubPreviewRef.current = null;
    setScrubPreview(null);
  }, []);
  const [videoDisplayMode, setVideoDisplayMode] = useState<VideoDisplayMode>("fit");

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

  useEffect(() => {
    if (!usesNativePlayer) return;
    setNativeVideoDisplayMode(videoDisplayMode);
  }, [usesNativePlayer, videoDisplayMode]);

  const { thumbnails, lookupCue } = useSeekThumbnails(
    fileId,
    type === "movie" ? "movie" : "episode",
    Boolean(fileId && !Number.isNaN(fileId)),
  );

  const audioTracks = useMemo(() => streamInfo?.audioTracks ?? [], [streamInfo?.audioTracks]);
  const defaultAudioTrack = audioTracks.find((track) => track.streamIndex === streamInfo?.audioStreamIndex) ??
    audioTracks.find((track) => track.isDefault) ?? audioTracks[0] ?? null;
  const activeAudioTrack = audioTracks.find((track) => track.index === selectedAudioTrackIndex) ?? defaultAudioTrack;
  const alternateAudioActive = Boolean(
    activeAudioTrack && defaultAudioTrack && activeAudioTrack.index !== defaultAudioTrack.index,
  );
  const basePlaybackStream = useMemo(
    () => resolvePlaybackStream(quality, streamInfo, { forceRemux }),
    [quality, streamInfo, forceRemux],
  );
  const watchItemKey = `${type}:${fileId}`;
  titleRef.current = title;
  streamInfoRef.current = streamInfo;

  if (boundWatchItemKey !== watchItemKey) {
    // Drop the previous episode before paint. The stream effect would otherwise
    // start with the old stream info and the video element would keep its frame.
    setBoundWatchItemKey(watchItemKey);
    setStreamInfo(null);
    setInitialResumeSeconds(null);
    setPlaybackHasBegun(false);
    setTitle(
      peekWatchPlaybackTitle(type, fileId) ||
        (mediaDetail?.id === Number(mediaId)
          ? buildPlaybackTitle(type, mediaDetail, fileId)
          : ""),
    );
    setPosterPath(posterPathForWatchItem(mediaDetail, type, fileId));
    setIsPlaying(false);
    setActiveVideoSlot("a");
    playbackHasBegunRef.current = false;
    streamInfoRef.current = null;
  }

  const getSubtitlePlaybackSeconds = useCallback(() => {
    const usingHls = usingHlsRef.current;
    if (usesNativePlayer) {
      return usingHls
        ? hlsStartOffsetRef.current + currentTimeRef.current
        : currentTimeRef.current;
    }
    const video = videoRef.current;
    if (!video) return 0;
    return resolveWebSubtitlePlaybackSeconds({
      usingHlsPlayback: usingHls,
      videoCurrentTime: video.currentTime,
      streamStartSeconds: pendingStreamStartRef.current,
      hlsStartOffsetLive: hlsStartOffsetRef.current,
      hlsStartOffset,
      initialResumeSeconds,
      playbackActive: true,
    });
  }, [usesNativePlayer, hlsStartOffset, initialResumeSeconds]);

  const {
    subtitles,
    activeSubtitle,
    activeVtt,
    subtitleError,
    subtitleListError,
    clearSubtitleError,
    setActiveSubtitle: selectWebSubtitle,
    prefetchMenuTracks,
    refreshSubtitles,
    removeSubtitleTrack,
    opensubtitlesConfigured,
    wyzieConfigured,
  } = useSubtitleTracks(
    fileId,
    type,
    videoRef,
    streamGeneration,
    usesNativePlayer && basePlaybackStream.usingHls ? hlsStartOffset : 0,
    {
      attachToVideo: !usesNativePlayer,
      displayMode: "dom-overlay",
    },
  );

  const activeSubtitleTrack = subtitles.find((track) => track.id === activeSubtitle) ?? null;
  const nativeEmbeddedSubtitleAllowed = usesNativePlayer &&
    quality === "original" &&
    !basePlaybackStream.usingHls &&
    !audioRemuxRequired &&
    supportsNativeEmbeddedBitmapSubtitles();
  const bitmapSubtitleRoute = resolveBitmapSubtitleRoute(
    activeSubtitle,
    subtitles,
    nativeEmbeddedSubtitleAllowed,
  );
  const nativeEmbeddedSubtitleOrdinal = bitmapSubtitleRoute.embeddedOrdinal;
  const burnSubtitleId = bitmapSubtitleRoute.burnSubtitleId;
  const playbackStream = useMemo(() => {
    const resolved = resolvePlaybackStream(quality, streamInfo, {
      forceRemux,
      burnSubtitleId,
    });
    if (burnSubtitleId != null) return resolved;
    if (!audioRemuxRequired || resolved.usingHls) return resolved;
    if (!streamInfo?.transcodingEnabled || !isHlsVideoCopySupported(streamInfo.videoCodec)) {
      return resolved;
    }
    return { usingHls: true, hlsQuality: "remux" as const, audioCompatNotice: null };
  }, [quality, streamInfo, forceRemux, audioRemuxRequired, burnSubtitleId]);
  const usingHlsPlayback = playbackStream.usingHls;
  const nativeDirectAudioOnly = usesNativePlayer && !usingHlsPlayback;
  const availableAudioTracks = useMemo(
    () => nativeDirectAudioOnly ? audioTracks.filter(isNativeTvDirectAudioTrack) : audioTracks,
    [audioTracks, nativeDirectAudioOnly],
  );
  const hasAlternateAudio = availableAudioTracks.length > 1;
  const canSwitchAudio = availableAudioTracks.length > 1 && (
    usesNativePlayer || Boolean(streamInfo?.transcodingEnabled && isHlsVideoCopySupported(streamInfo.videoCodec))
  );
  if (boundWatchItemKey === watchItemKey && initialResumeSeconds !== null &&
      !qualityHandoffInFlightRef.current) {
    usingHlsRef.current = usingHlsPlayback;
  }
  const subtitleSync = useSubtitleSync(activeSubtitle);

  const selectSubtitle = useCallback(
    (subtitleId: number | null) => {
      activeSubtitleRef.current = subtitleId;
      selectWebSubtitle(subtitleId);
    },
    [selectWebSubtitle],
  );

  useEffect(() => {
    if (!subtitleMenuOpen) return;
    prefetchMenuTracks();
  }, [subtitleMenuOpen, prefetchMenuTracks]);

  useEffect(() => {
    if (!subtitleMenuOpen) collapseSubtitleTrackActions();
  }, [subtitleMenuOpen]);

  const posterUrl = tvImageUrl(posterPath, { hd: true });
  const previewUrl = tvImageUrl(streamInfo?.previewPath ?? previewPathForWatchItem(
    mediaDetail?.id === Number(mediaId) ? mediaDetail : null, type, fileId,
  ), { hd: true });
  const backHref =
    mediaId && !Number.isNaN(parseInt(mediaId, 10))
      ? routes.media(parseInt(mediaId, 10))
      : routes.home();

  useEffect(() => {
    prefetchWatchExitTarget(router, backHref, mediaId);
  }, [router, backHref, mediaId]);

  const exitWatch = useCallback(() => {
    cancelHoldScrub();
    clearPendingSkip();
    if (progressInterval.current) {
      clearInterval(progressInterval.current);
      progressInterval.current = null;
    }
    saveProgressRef.current();

    if (usesNativePlayer) {
      // Stop immediately; route-level cleanup remains a safety net. Bringing
      // the WebView forward prevents a native-surface/background flash.
      stopNativePlayback();
      raiseNativeWebOverlay();
    } else {
      videoRef.current?.pause();
      destroyHlsInstance(hlsRef.current);
      hlsRef.current = null;
    }

    router.replace(backHref);
    if (usingHlsRef.current && !Number.isNaN(fileId)) {
      void api.stopStream(fileId, type).catch(() => {});
    }
  }, [router, backHref, usesNativePlayer, fileId, type, clearPendingSkip, cancelHoldScrub]);

  const handlePlaybackFinished = useCallback(() => {
    exitWatch();
  }, [exitWatch]);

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
    tvCreditsMarker: creditsMarker,
    // Replace so binge episodes do not stack /watch under the title page.
    onNavigate: (href) => router.replace(href),
    onFinished: handlePlaybackFinished,
  });
  const syncPlaybackProgressRef = useRef(syncPlaybackProgress);
  const notifyPlaybackEndedRef = useRef(notifyPlaybackEnded);
  syncPlaybackProgressRef.current = syncPlaybackProgress;
  notifyPlaybackEndedRef.current = notifyPlaybackEnded;

  const isPreparing = initialResumeSeconds === null;
  useMarkTvBootReadyWhen(!isPreparing || Boolean(error));
  const showLoadingOverlay =
    !error &&
    !(!usingHlsPlayback && optimisticAbsoluteSeconds !== null) &&
    (isPreparing || (buffering && !playbackHasBegun));
  // Only error/countdown block chrome — initial buffering may last longer on HLS
  // transcode (e.g. persisted quality) and must not eat the first D-pad reveal.
  const blockingOverlayVisible = Boolean(
    error || countdown || serverOutageVisible,
  );
  const blockingOverlayVisibleRef = useRef(blockingOverlayVisible);
  blockingOverlayVisibleRef.current = blockingOverlayVisible;

  const captureStreamRestartPosition = useCallback(() => {
    const absoluteTime = getPlaybackRestartSeconds({
      usingHls: usingHlsRef.current,
      hlsStartOffset: hlsStartOffsetRef.current,
      relativeSeconds: currentTimeRef.current,
      stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
    });
    pendingStreamStartRef.current = absoluteTime;
    lastStableAbsoluteSecondsRef.current = absoluteTime;
    return absoluteTime;
  }, []);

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

  const previousConnectionUnreachableRef = useRef(connectionUnreachable);
  useEffect(() => {
    const wasUnreachable = previousConnectionUnreachableRef.current;
    previousConnectionUnreachableRef.current = connectionUnreachable;
    if (!wasUnreachable || connectionUnreachable || !error) return;
    // A network outage may have exhausted ExoPlayer/hls.js retries. Once the
    // server answers again, resume this title from the last known position
    // instead of leaving the viewer on a playback-error card.
    setError(null);
    requestStreamRestartAt(captureStreamRestartPosition());
  }, [
    captureStreamRestartPosition,
    connectionUnreachable,
    error,
    requestStreamRestartAt,
  ]);

  useEffect(() => {
    if (error) reportPlaybackBufferAhead(0);
  }, [error]);

  useEffect(() => () => reportPlaybackBufferAhead(0), []);

  /** HLS transcode/remux sessions expire server-side after idle — restart at current position. */
  const restartNativeHlsAtCurrentPosition = useCallback(() => {
    if (usingHlsRef.current && Number.isSafeInteger(fileId)) {
      // Superseded remux sessions otherwise stay active for minutes and
      // compete with the replacement during a 4K recovery cascade.
      void api.stopStream(fileId, type).catch(() => {});
    }
    requestStreamRestartAt(captureStreamRestartPosition());
  }, [captureStreamRestartPosition, fileId, requestStreamRestartAt, type]);

  const resumeNativeWithRecovery = useCallback(() => {
    const pausedMs = nativePausedAtRef.current
      ? Date.now() - nativePausedAtRef.current
      : 0;
    // Server drops idle transcode sessions after ~10 min. Keep a several-minute
    // pause in the existing player so resume does not flash a fresh load/buffer.
    if (usingHlsRef.current && pausedMs >= WATCH_NATIVE_HLS_PAUSE_RESTART_MS) {
      restartNativeHlsAtCurrentPosition();
      return;
    }
    resumeNativePlayback();
  }, [restartNativeHlsAtCurrentPosition]);

  const failThroughNativePlayback = useCallback(() => {
    const session = nativePlaySessionRef.current;
    if (nativeErrorHandledSessionRef.current >= session) return;
    nativeErrorHandledSessionRef.current = session;
    nativeMidBufferStartedAtRef.current = null;

    setBuffering(false);
    setBufferingMidPlayback(false);
    const info = streamInfoRef.current;
    if (
      usingHlsRef.current &&
      info?.transcodingEnabled &&
      nativeHlsRecoveryAttemptsRef.current < 3
    ) {
      nativeHlsRecoveryAttemptsRef.current += 1;
      qualityHandoffRef.current = playbackHasBegunRef.current;
      qualityHandoffInFlightRef.current = qualityHandoffRef.current;
      restartNativeHlsAtCurrentPosition();
      return;
    }
    setError(
      usingHlsRef.current
        ? "Playback failed. Try Original again or pick a lower quality from the settings menu."
        : "Playback stopped on the original stream. Choose another audio track or try again.",
    );
  }, [restartNativeHlsAtCurrentPosition]);

  const failThroughNativePlaybackRef = useRef(failThroughNativePlayback);
  failThroughNativePlaybackRef.current = failThroughNativePlayback;

  useDocumentTitle(title || null);

  useLayoutEffect(() => {
    if (panelOpen) return;
    const target = menuReturnFocusRef.current;
    menuReturnFocusRef.current = null;
    if (target?.isConnected && !target.matches(":disabled")) focusTvItem(target);
  }, [panelOpen]);

  const closeMenus = useCallback(() => {
    setAudioMenuOpen(false);
    setSubtitleMenuOpen(false);
    setSubtitleAppearanceOpen(false);
    setQualityMenuOpen(false);
    setChapterMenuOpen(false);
    setAudioTrackError(null);
  }, []);

  const showWatchDrawerTab = useCallback((tab: "audio" | "subtitles" | "appearance") => {
    setAudioMenuOpen(tab === "audio");
    setSubtitleMenuOpen(tab === "subtitles");
    setSubtitleAppearanceOpen(tab === "appearance");
    setQualityMenuOpen(false);
    setAudioTrackError(null);
  }, []);

  const focusPlayControl = useCallback(() => {
    requestAnimationFrame(() => {
      const play = playButtonRef.current;
      if (play) focusTvItem(play);
    });
  }, []);

  const focusScrubControl = useCallback(() => {
    requestAnimationFrame(() => {
      const scrub = scrubButtonRef.current;
      if (!scrub) return;
      focusTvItem(scrub);
      setScrubPreview(progressRef.current);
    });
  }, []);

  const clearHideControlsTimer = useCallback(() => {
    if (hideControlsTimer.current) {
      clearTimeout(hideControlsTimer.current);
      hideControlsTimer.current = null;
    }
  }, []);

  const playbackIsPlaying = useCallback(() => {
    if (usesNativePlayer) return nativeIsPlayingRef.current;
    const video = videoRef.current;
    return Boolean(video && !video.paused);
  }, [usesNativePlayer]);

  const hideWatchChrome = useCallback(() => {
    discardScrubPreview();
    clearHideControlsTimer();
    setShowControls(false);
    showControlsRef.current = false;
    controlsRevealedAtRef.current = null;
    releaseWatchFocus();
  }, [clearHideControlsTimer, discardScrubPreview, releaseWatchFocus]);

  const scheduleWatchChromeHide = useCallback(
    (autoHideRequested = true) => {
      clearHideControlsTimer();
      if (blockingOverlayVisibleRef.current) return;
      if (
        !shouldScheduleWatchChromeHide({
          autoHideRequested,
          playing: playbackIsPlaying(),
          panelOpen: panelOpenRef.current,
        })
      ) {
        return;
      }
      hideControlsTimer.current = setTimeout(() => {
        hideControlsTimer.current = null;
        if (blockingOverlayVisibleRef.current) return;
        if (
          !shouldScheduleWatchChromeHide({
            autoHideRequested: true,
            playing: playbackIsPlaying(),
            panelOpen: panelOpenRef.current,
          })
        ) {
          return;
        }
        hideWatchChrome();
      }, WATCH_CONTROLS_IDLE_MS);
    },
    [clearHideControlsTimer, hideWatchChrome, playbackIsPlaying],
  );

  const revealControls = useCallback(
    (_autoHide = true, focusPlay = false) => {
      if (blockingOverlayVisible) return;
      cancelHoldScrub();
      if (skipFeedbackRef.current) clearSkipFeedback();
      controlsRevealedAtRef.current = Date.now();
      const wasHidden = !showControlsRef.current;
      showControlsRef.current = true;
      setShowControls(true);
      if (usesNativePlayer) {
        // Raise immediately — do not wait for a React state transition.
        // If chrome was already "visible" in React while overlay alpha was 0
        // (native start used to stomp it), setShowControls(true) is a no-op
        // and the overlay effect would never re-run. Re-assert z-order even
        // when last alpha is already 1 (next title after hide-chrome).
        raiseNativeWebOverlay();
        if (wasHidden) syncNativePlaybackState();
      }
      if (focusPlay) {
        pendingRevealFocusRef.current = "play";
      }
      scheduleWatchChromeHide();
    },
    [blockingOverlayVisible, usesNativePlayer, scheduleWatchChromeHide, clearSkipFeedback, cancelHoldScrub],
  );

  const applyNativePlaybackOverlayAlpha = useCallback(() => {
    const next = nativeWebOverlayAlpha({
      controlsVisible: showControlsRef.current || panelOpenRef.current,
      blockingOverlayVisible: blockingOverlayVisibleRef.current,
      showMidPlaybackBuffering: false,
      skipFeedbackVisible: Boolean(skipFeedbackRef.current),
      skipPromptVisible: introPromptVisibleRef.current,
      holdScrubVisible: holdScrubPreviewRef.current !== null,
      nativePlaybackBegun: playbackHasBegunRef.current,
    });
    if (next === 1) {
      raiseNativeWebOverlay();
      return;
    }
    setNativeWebOverlayAlpha(0, true);
  }, [holdScrubPreviewRef]);

  const updateBufferedPosition = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;

    const ranges = readAbsoluteScrubberBufferedRanges(video, {
      hlsStartOffset: usingHlsRef.current ? hlsStartOffsetRef.current : 0,
      usingHls: usingHlsRef.current,
      seekTargetSeconds: scrubberBufferSeekRef.current?.targetSeconds,
    });
    if (ranges.length > 0) scrubberBufferSeekRef.current = null;
    setBufferedRanges(ranges);
    reportPlaybackBufferAhead(
      video.ended ? 0 : getContiguousBufferedAhead(video),
    );
  }, []);
  const updateBufferedPositionRef = useRef(updateBufferedPosition);
  updateBufferedPositionRef.current = updateBufferedPosition;

  const saveProgress = useCallback(async (completed = false) => {
    if (!fileId || initialResumeSeconds === null) return;

    const durationMs = Math.floor(
      sourceDurationMs || (duration ? duration * 1000 : 0),
    );
    if (!durationMs) return;
    if (completed) playbackCompletedRef.current = true;

    const liveSeconds = usingHlsRef.current
      ? hlsStartOffsetRef.current + currentTimeRef.current
      : currentTimeRef.current;
    // Never persist a spot behind the last known-good position (guards
    // against a transient reset during restart/recovery).
    const positionMs = resolveSavedProgressPositionMs({
      completed: playbackCompletedRef.current,
      durationMs,
      liveSeconds,
      stableSeconds: lastStableAbsoluteSecondsRef.current,
    });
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
          title: titleRef.current || null,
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
    duration,
    mediaId,
    mediaDetail,
    posterPath,
  ]);

  useEffect(() => {
    // Keep the outgoing episode's writer until its stream cleanup has run.
    saveProgressRef.current = saveProgress;
  }, [saveProgress]);

  const changeQuality = useCallback(
    (nextQuality: StreamQuality) => {
      const relativeSeconds = usesNativePlayer
        ? currentTime
        : videoRef.current?.currentTime ?? currentTime;
      const absoluteTime = getPlaybackRestartSeconds({
        usingHls: usingHlsRef.current,
        hlsStartOffset: hlsStartOffsetRef.current,
        relativeSeconds,
        stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
      });
      pendingStreamStartRef.current = absoluteTime;
      lastStableAbsoluteSecondsRef.current = absoluteTime;
      requestStreamRestartAt(absoluteTime);
      const requestedAudioTrackIndex = selectedAudioTrackIndexRef.current;
      const selectedIsAlternate = requestedAudioTrackIndex != null && defaultAudioTrack != null &&
        requestedAudioTrackIndex !== defaultAudioTrack.index;
      setPlaybackAudioTrackIndex(requestedAudioTrackIndex);
      setAudioRemuxRequired((current) => selectedIsAlternate && (current || !usesNativePlayer));
      qualityHandoffRef.current = playbackHasBegunRef.current;
      qualityHandoffInFlightRef.current = qualityHandoffRef.current;
      setQuality(nextQuality);
      if (fileId && !Number.isNaN(fileId)) {
        persistPlaybackQuality(nextQuality, {
          itemType: type === "movie" ? "movie" : "episode",
          itemId: fileId,
        });
      }
      nativeRemuxFallbackRef.current = false;
      setForceRemux(false);
      closeMenus();
      setError(null);
      revealControls(true);
    },
    [
      closeMenus,
      defaultAudioTrack,
      fileId,
      revealControls,
      type,
      usesNativePlayer,
      currentTime,
      requestStreamRestartAt,
    ],
  );

  const changeAudioTrack = useCallback(
    (trackIndex: number) => {
      const track = availableAudioTracks.find((option) => option.index === trackIndex);
      if (!track) return;
      setAudioTrackError(null);
      if (selectedAudioTrackIndex === trackIndex) {
        closeMenus();
        revealControls(true);
        return;
      }

      if (usesNativePlayer && !usingHlsRef.current) {
        if (selectNativeAudioTrack(trackIndex)) {
          selectedAudioTrackIndexRef.current = trackIndex;
          setSelectedAudioTrackIndex(trackIndex);
          closeMenus();
          revealControls(true);
          return;
        }
        setAudioTrackError("This TV could not decode that audio track directly. The current audio is still playing.");
        return;
      }

      const info = streamInfoRef.current;
      const canRemuxAudio = Boolean(
        info?.transcodingEnabled && isHlsVideoCopySupported(info.videoCodec),
      );
      if (!usingHlsRef.current && !canRemuxAudio) return;

      const relativeSeconds = usesNativePlayer
        ? currentTime
        : videoRef.current?.currentTime ?? currentTime;
      const absoluteTime = getPlaybackRestartSeconds({
        usingHls: usingHlsRef.current,
        hlsStartOffset: hlsStartOffsetRef.current,
        relativeSeconds,
        stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
      });
      pendingStreamStartRef.current = absoluteTime;
      lastStableAbsoluteSecondsRef.current = absoluteTime;
      qualityHandoffRef.current = playbackHasBegunRef.current;
      qualityHandoffInFlightRef.current = qualityHandoffRef.current;
      requestStreamRestartAt(absoluteTime);
      selectedAudioTrackIndexRef.current = trackIndex;
      setSelectedAudioTrackIndex(trackIndex);
      setPlaybackAudioTrackIndex(trackIndex);
      setAudioRemuxRequired(trackIndex !== defaultAudioTrack?.index);
      closeMenus();
      setError(null);
      revealControls(true);
    },
    [
      availableAudioTracks,
      closeMenus,
      currentTime,
      defaultAudioTrack,
      requestStreamRestartAt,
      revealControls,
      selectedAudioTrackIndex,
      usesNativePlayer,
    ],
  );

  const syncNativeSubtitles = useCallback(
    (options?: { restartOnFailure?: boolean }) => {
      if (!usesNativePlayer) return true;
      const info = streamInfoRef.current;
      if (!info || initialResumeSeconds === null || !fileId) return false;

      const syncGeneration = ++nativeSubtitleSyncGenerationRef.current;
      const syncSession = nativePlaySessionRef.current;
      const syncEpoch = nativePlaybackEpochRef.current;
      const subtitleId = activeSubtitleRef.current;
      const stream = playbackStream;
      const usingHls = stream.usingHls;
      const syncDelay = subtitleSync.offsetSeconds;
      const subtitleOffset = usingHls ? hlsStartOffsetRef.current : 0;
      const bitmapSelected = subtitles.find((track) => track.id === subtitleId)?.kind === "bitmap";
      const embeddedSubtitle = nativeEmbeddedSubtitleAllowed && !usingHls
        ? embeddedBitmapSubtitleOrdinal(subtitleId, subtitles)
        : null;
      const timingKey =
        subtitleId == null || bitmapSelected
          ? embeddedSubtitle != null
            ? `${syncSession}:${syncEpoch}:embedded:${embeddedSubtitle}`
            : `${syncSession}:${syncEpoch}:off`
          : `${syncSession}:${syncEpoch}:${subtitleId}:${usingHls ? subtitleOffset.toFixed(3) : "direct"}:${syncDelay.toFixed(3)}`;
      if (
        nativeSubtitleTimingKeyRef.current === timingKey &&
        nativeSubtitlesSyncedSessionRef.current === syncSession
      ) {
        return true;
      }
      const subtitleUrl =
        subtitleId != null && !bitmapSelected
          ? toAbsoluteMediaUrl(api.subtitleUrl(subtitleId, subtitleOffset, syncDelay))
          : undefined;

      if (subtitleId == null || bitmapSelected) {
        if (embeddedSubtitle != null) {
          if (!selectNativeEmbeddedSubtitle(embeddedSubtitle)) return false;
        } else {
          applyNativeSubtitleTrack({});
        }
        nativeSubtitlesSyncedSessionRef.current = syncSession;
        nativeSubtitleTimingKeyRef.current = timingKey;
        return true;
      }

      const cachedVtt = peekPreparedSubtitleVtt(subtitleId, subtitleOffset, syncDelay);
      if (
        applyNativeSubtitleTrack({
          subtitleUrl,
          vtt: cachedVtt,
        })
      ) {
        nativeSubtitlesSyncedSessionRef.current = syncSession;
        nativeSubtitleTimingKeyRef.current = timingKey;
        if (!cachedVtt) {
          void prepareWebSubtitleVtt(subtitleId, subtitleOffset, undefined, syncDelay).then((prepared) => {
            if (
              syncGeneration !== nativeSubtitleSyncGenerationRef.current ||
              nativePlaySessionRef.current !== syncSession ||
              nativePlaybackEpochRef.current !== syncEpoch ||
              activeSubtitleRef.current !== subtitleId ||
              !prepared.ok
            ) {
              return;
            }
            const currentOffset = usingHlsRef.current ? hlsStartOffsetRef.current : 0;
            if (Math.abs(currentOffset - subtitleOffset) > 0.05) return;
            applyNativeSubtitleTrack({ subtitleUrl, vtt: prepared.vtt });
          });
        }
        return true;
      }

      if (options?.restartOnFailure === false) return false;

      const relativeTime = currentTimeRef.current;
      const absoluteTime = getPlaybackRestartSeconds({
        usingHls,
        hlsStartOffset: hlsStartOffsetRef.current,
        relativeSeconds: relativeTime,
        stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
      });
      lastStableAbsoluteSecondsRef.current = absoluteTime;
      const relativeUrl = usingHls
        ? api.streamUrl(
            fileId,
            type === "movie" ? "movie" : "episode",
            quality,
            absoluteTime,
            streamGeneration,
            stream.hlsQuality,
            selectedAudioTrackIndexRef.current,
            burnSubtitleId,
          )
        : api.streamUrl(fileId, type === "movie" ? "movie" : "episode", "original");

      nativePlaySessionRef.current += 1;
      nativePlaybackFailedRef.current = false;
      reportPlaybackBufferAhead(0);
      nativeErrorHandledSessionRef.current = nativePlaySessionRef.current - 1;
      nativeSubtitlesSyncedSessionRef.current = -1;
      nativeSubtitleTimingKeyRef.current = null;
      nativeSubtitleSyncGenerationRef.current += 1;
      nativeAwaitingFreshEpochRef.current = true;

      startNativePlayback({
        url: toAbsoluteMediaUrl(relativeUrl),
        title: titleRef.current || "MEDIA!",
        posterUrl: posterUrl ? toAbsoluteMediaUrl(posterUrl) : undefined,
        fileId,
        profileId: currentProfileId ?? undefined,
        itemType: type === "movie" ? "movie" : "episode",
        startSeconds: usingHls ? 0 : absoluteTime,
        durationMs: sourceDurationMs || info.durationMs || 0,
        isHls: usingHls,
        isHdr: needsHdrToneMap(info.dynamicRange),
        dolbyVision: info.dynamicRange?.dolbyVision ?? false,
        subtitleUrl,
        sourceHeight: info.height ?? 0,
        sourceWidth: info.width ?? 0,
        sourceFps: info.fps ?? undefined,
        audioTrackIndex: selectedAudioTrackIndexRef.current ?? undefined,
      });
      // New titles reset playbackHasBegunRef in the fileId effect, so a stale
      // showControlsRef still raises the overlay. Mid-play restarts keep the
      // native surface up when chrome is already hidden.
      applyNativePlaybackOverlayAlpha();

      if (usingHls && relativeTime > 0) {
        seekNativePlayback(relativeTime * 1000);
      }

      return true;
    },
    [
      usesNativePlayer,
      fileId,
      type,
      playbackStream,
      streamGeneration,
      sourceDurationMs,
      initialResumeSeconds,
      subtitleSync.offsetSeconds,
      applyNativePlaybackOverlayAlpha,
      subtitles,
      burnSubtitleId,
      nativeEmbeddedSubtitleAllowed,
    ],
  );

  const selectSubtitleOnNative = useCallback(
    (subtitleId: number | null, knownTrack?: SubtitleTrack) => {
      const availableTracks = knownTrack && !subtitles.some((track) => track.id === knownTrack.id)
        ? [...subtitles, knownTrack]
        : subtitles;
      const nextTrack = availableTracks.find((track) => track.id === subtitleId) ?? null;
      const nextBitmapRoute = resolveBitmapSubtitleRoute(
        subtitleId,
        availableTracks,
        nativeEmbeddedSubtitleAllowed,
      );
      if (
        nextTrack?.kind === "bitmap" &&
        !transcodingEnabled &&
        nextBitmapRoute.burnSubtitleId != null
      ) {
        setError("Enable transcoding to display bitmap subtitles.");
        return;
      }
      const nextBurnId = nextBitmapRoute.burnSubtitleId;
      const burnChanged = nextBurnId !== burnSubtitleId;
      selectSubtitle(subtitleId);
      if (burnChanged) {
        const relativeSeconds = usesNativePlayer
          ? currentTime
          : videoRef.current?.currentTime ?? currentTime;
        const absoluteTime = getPlaybackRestartSeconds({
          usingHls: usingHlsRef.current,
          hlsStartOffset: hlsStartOffsetRef.current,
          relativeSeconds,
          stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
        });
        pendingStreamStartRef.current = absoluteTime;
        lastStableAbsoluteSecondsRef.current = absoluteTime;
        qualityHandoffRef.current = playbackHasBegunRef.current;
        qualityHandoffInFlightRef.current = qualityHandoffRef.current;
        requestStreamRestartAt(absoluteTime);
        nativeRemuxFallbackRef.current = false;
        setForceRemux(false);
        return;
      }
      if (!usesNativePlayer) return;
      nativeSubtitlesSyncedSessionRef.current = -1;
      void syncNativeSubtitles({ restartOnFailure: false });
    },
    [
      burnSubtitleId,
      currentTime,
      requestStreamRestartAt,
      selectSubtitle,
      subtitles,
      syncNativeSubtitles,
      transcodingEnabled,
      usesNativePlayer,
      nativeEmbeddedSubtitleAllowed,
    ],
  );

  useEffect(() => {
    if (!usesNativePlayer) return;

    // Prepare the native surface early, but keep the WebView opaque + black until
    // ExoPlayer reports ready — flipping data-native-video immediately made the
    // whole shell transparent and felt like a layout thrash on enter.
    prepareNativeVideoOverlay();
    applySubtitleStyles(readSubtitleStyles());
    return registerNativePlayerHandlers({
      onState: (state) => {
        if (!Number.isFinite(state.currentTime) || state.currentTime < 0) return;
        const activeStream = streamInfoRef.current;
        const activeType = currentWatchTypeRef.current === "movie" ? "movie" : "episode";
        if (
          !activeStream ||
          activeStream.id !== currentFileIdRef.current ||
          activeStream.type !== activeType
        ) {
          return;
        }
        const previousEpoch = nativePlaybackEpochRef.current;
        const epochState = resolveNativePlaybackEpochState({
          incomingEpoch: state.playbackEpoch,
          currentEpoch: previousEpoch,
          awaitingFreshEpoch: nativeAwaitingFreshEpochRef.current,
        });
        if (!epochState.accept) return;
        nativeAwaitingFreshEpochRef.current = epochState.awaitingFreshEpoch;
        const epochChanged =
          typeof state.playbackEpoch === "number" &&
          epochState.currentEpoch !== previousEpoch;
        nativePlaybackEpochRef.current = epochState.currentEpoch;

        if (epochChanged && qualityHandoffInFlightRef.current) {
          hlsStartOffsetRef.current = pendingHlsOffsetRef.current;
          setHlsStartOffset(pendingHlsOffsetRef.current);
          qualityHandoffInFlightRef.current = false;
          usingHlsRef.current = pendingUsingHlsRef.current;
          wasUsingHlsRef.current = pendingUsingHlsRef.current;
          const stopOutgoing = pendingStopOutgoingStreamRef.current;
          pendingStopOutgoingStreamRef.current = null;
          if (stopOutgoing) {
            void api.stopStream(stopOutgoing.fileId, stopOutgoing.type).catch(() => {});
          }
        } else if (
          typeof state.playbackEpoch !== "number" &&
          qualityHandoffInFlightRef.current
        ) {
          // Older APKs replace the player immediately and do not emit playbackEpoch.
          hlsStartOffsetRef.current = pendingHlsOffsetRef.current;
          setHlsStartOffset(pendingHlsOffsetRef.current);
          qualityHandoffInFlightRef.current = false;
          usingHlsRef.current = pendingUsingHlsRef.current;
          wasUsingHlsRef.current = pendingUsingHlsRef.current;
          const stopOutgoing = pendingStopOutgoingStreamRef.current;
          pendingStopOutgoingStreamRef.current = null;
          if (stopOutgoing) {
            void api.stopStream(stopOutgoing.fileId, stopOutgoing.type).catch(() => {});
          }
        }

        currentTimeRef.current = state.currentTime;
        const controlsNeedPaint = showControlsRef.current || panelOpenRef.current;
        const optimistic = optimisticAbsoluteSecondsRef.current;
        if (optimistic !== null) {
          const liveAbsolute = getPlaybackAbsoluteSeconds({
            usingHls: usingHlsRef.current,
            hlsStartOffset: hlsStartOffsetRef.current,
            relativeSeconds: state.currentTime,
          });
          if (shouldClearOptimisticSeek(liveAbsolute, optimistic)) {
            updateOptimisticSeek(null);
          }
        }
        // Keep ordinary ticks in refs while chrome is hidden, but paint when
        // the intro prompt enters, fades, or leaves without a remote keypress.
        const absoluteForPrompt = getPlaybackAbsoluteSeconds({
          usingHls: usingHlsRef.current,
          hlsStartOffset: hlsStartOffsetRef.current,
          relativeSeconds: state.currentTime,
        });
        const durationForPrompt =
          (streamInfoRef.current?.durationMs || 0) / 1000 ||
          (state.duration > 0
            ? usingHlsRef.current
              ? hlsStartOffsetRef.current + state.duration
              : state.duration
            : 0);
        const nearNextEpisodePrompt =
          durationForPrompt > 0 &&
          durationForPrompt - absoluteForPrompt <= NEXT_EPISODE_COUNTDOWN_SECONDS + 1;
        const paintedAbsolute = getPlaybackAbsoluteSeconds({
          usingHls: usingHlsRef.current,
          hlsStartOffset: hlsStartOffsetRef.current,
          relativeSeconds: nativePaintTimeRef.current,
        });
        const introPromptChanged = tvIntroPromptChanged(
          playbackMarkersRef.current,
          paintedAbsolute,
          absoluteForPrompt,
          durationForPrompt,
        );
        if (
          introPromptChanged ||
          ((controlsNeedPaint || nearNextEpisodePrompt) &&
            Math.abs(state.currentTime - nativePaintTimeRef.current) >= 0.25)
        ) {
          nativePaintTimeRef.current = state.currentTime;
          setCurrentTime(state.currentTime);
        }
        if (state.duration > 0) setDuration(state.duration);
        syncPlaybackProgressRef.current(absoluteForPrompt, durationForPrompt);
        if (!state.isBuffering) {
          const absoluteTime = usingHlsRef.current
            ? hlsStartOffsetRef.current + state.currentTime
            : state.currentTime;
          lastStableAbsoluteSecondsRef.current = nextStableAbsoluteSeconds(
            lastStableAbsoluteSecondsRef.current,
            absoluteTime,
          );
        }
        if (nativeWasPlayingRef.current && !state.isPlaying) {
          saveProgressRef.current();
        }
        nativeWasPlayingRef.current = state.isPlaying;
        nativeIsPlayingRef.current = state.isPlaying;
        if (state.isPlaying) {
          nativePausedAtRef.current = null;
        } else if (nativePausedAtRef.current === null) {
          nativePausedAtRef.current = Date.now();
        }
        if (nativePlayingPaintRef.current !== state.isPlaying) {
          nativePlayingPaintRef.current = state.isPlaying;
          setIsPlaying(state.isPlaying);
        }
        const initialBuffering = state.isBuffering && !state.ready && !playbackHasBegunRef.current;
        // Prefer sticky native `ready`; fall back to local begun flag for older APKs
        // where ready was momentary STATE_READY (mutually exclusive with buffering).
        const midBuffering =
          state.isBuffering && (state.ready || playbackHasBegunRef.current);
        const nowMs = Date.now();
        nativeMidBufferStartedAtRef.current = updateNativeMidBufferWatchdog(
          nativeMidBufferStartedAtRef.current,
          { buffering: midBuffering, progressing: state.isBufferingProgressing, nowMs },
        );
        if (
          shouldFailThroughContinuousMidBuffer({
            bufferingMidPlayback: midBuffering,
            bufferingStartedAtMs: nativeMidBufferStartedAtRef.current,
            lastUserSeekAtMs: lastNativeUserSeekAtRef.current,
            nowMs,
          })
        ) {
          // Backup for hung BUFFERING that never trips native onError (older APK
          // or a stall clock that never advances). Same remux/HLS ladder.
          failThroughNativePlaybackRef.current();
          return;
        }
        if (nativeBufferingPaintRef.current !== initialBuffering) {
          nativeBufferingPaintRef.current = initialBuffering;
          setBuffering(initialBuffering);
        }
        if (nativeMidBufferPaintRef.current !== midBuffering) {
          nativeMidBufferPaintRef.current = midBuffering;
          // Ignore sub-second ExoPlayer BUFFERING blips so progressive
          // micro-underruns do not flash "Buffering…" mid-show.
          if (nativeMidBufferDebounceRef.current) {
            clearTimeout(nativeMidBufferDebounceRef.current);
            nativeMidBufferDebounceRef.current = null;
          }
          if (!midBuffering) {
            setBufferingMidPlayback(false);
          } else {
            // The native player handles recovery. Only paint the buffering UI here.
            nativeMidBufferDebounceRef.current = setTimeout(() => {
              nativeMidBufferDebounceRef.current = null;
              setBufferingMidPlayback(true);
            }, 700);
          }
        }
        if (
          shouldExposeNativeVideoSurface(state) &&
          document.documentElement.hasAttribute("data-tv-watch-active")
        ) {
          playbackHasBegunRef.current = true;
          setPlaybackHasBegun((begun) => begun || true);
          // Reveal the native surface only once frames are flowing — keeps enter
          // covered in opaque black instead of a transparent shell thrash.
          document.documentElement.setAttribute("data-native-video", "true");
          if (showControlsRef.current || panelOpenRef.current) {
            raiseNativeWebOverlay();
          }
        }
        const nativeBufferedEnd = Math.max(
          Number.isFinite(state.buffered) ? state.buffered : 0,
          ...(state.bufferedRanges ?? []).map((range) => range.end),
        );
        reportPlaybackBufferAhead(
          nativePlaybackFailedRef.current || !playbackHasBegunRef.current
            ? 0
            : Math.max(0, nativeBufferedEnd - state.currentTime),
        );
        if (
          state.ready &&
          activeSubtitleRef.current != null &&
          nativeSubtitlesSyncedSessionRef.current !== nativePlaySessionRef.current
        ) {
          void syncNativeSubtitles({ restartOnFailure: false });
        }
        // Keep seek decisions current, but don't repaint the hidden scrubber
        // every time the playhead moves. Reveal requests a fresh snapshot.
        nativeBufferedEndRef.current = state.buffered;
        const offset = usingHlsRef.current ? hlsStartOffsetRef.current : 0;
        const bufferSeek = scrubberBufferSeekRef.current;
        if (bufferSeek !== null) {
          // Ignore snapshots from before the seek and from a stream that is
          // still refilling. An HLS restart must also replace the old stream.
          if (
            state.isBuffering ||
            !state.ready ||
            (state.playbackEpoch !== undefined && state.playbackEpoch === bufferSeek.previousNativeEpoch) ||
            !shouldClearOptimisticSeek(offset + state.currentTime, bufferSeek.targetSeconds)
          ) {
            return;
          }
          scrubberBufferSeekRef.current = null;
        }
        if (!controlsNeedPaint && !midBuffering) return;
        const relativeRanges =
          state.bufferedRanges && state.bufferedRanges.length > 0
            ? state.bufferedRanges
            : [{ start: 0, end: state.buffered }];
        const scrubberRanges = getScrubberBufferedRanges(
          relativeRanges,
          state.currentTime,
        );
        const absoluteRanges = scrubberRanges.map((range) => ({
          start: range.start + offset,
          end: range.end + offset,
        }));
        const rangesKey = absoluteRanges
          .map((range) => `${range.start.toFixed(1)}-${range.end.toFixed(1)}`)
          .join("|");
        // ExoPlayer briefly reports no ranges while reopening a paused HLS
        // request. Keep the last valid bar during that buffering transition;
        // otherwise the playhead visibly jumps to a zero-length buffer before
        // the replacement range arrives.
        const hasUsableRanges = absoluteRanges.some((range) => range.end > range.start + 0.05);
        if (
          (hasUsableRanges || !state.isBuffering) &&
          rangesKey !== lastBufferedRangesKeyRef.current
        ) {
          lastBufferedRangesKeyRef.current = rangesKey;
          setBufferedRanges(absoluteRanges);
        }
      },
      onError: () => {
        nativePlaybackFailedRef.current = true;
        reportPlaybackBufferAhead(0);
        failThroughNativePlaybackRef.current();
      },
      onEnded: (ended) => {
        if (nativeAwaitingFreshEpochRef.current) return;
        const activeStream = streamInfoRef.current;
        const activeType = currentWatchTypeRef.current === "movie" ? "movie" : "episode";
        if (
          !activeStream ||
          activeStream.id !== currentFileIdRef.current ||
          activeStream.type !== activeType
        ) {
          return;
        }
        const endedEpoch = ended?.playbackEpoch;
        if (
          typeof endedEpoch === "number" &&
          Number.isFinite(endedEpoch) &&
          endedEpoch !== nativePlaybackEpochRef.current
        ) {
          return;
        }
        const endedFileId = currentFileIdRef.current;
        const sourceSeconds = (activeStream.durationMs || 0) / 1000;
        if (
          usingHlsRef.current &&
          isSpuriousHlsEnded({
            usingHls: true,
            relativeSeconds: currentTimeRef.current,
            hlsStartOffset: hlsStartOffsetRef.current,
            sourceDurationSeconds: sourceSeconds,
          })
        ) {
          setBuffering(true);
          restartNativeHlsAtCurrentPosition();
          return;
        }
        setIsPlaying(false);
        reportPlaybackBufferAhead(0);
        void saveProgressRef.current(true).then(() => {
          if (currentFileIdRef.current !== endedFileId) return;
          if (nativeAwaitingFreshEpochRef.current) return;
          const currentStream = streamInfoRef.current;
          if (
            !currentStream ||
            currentStream.id !== endedFileId ||
            currentStream.type !== activeType
          ) {
            return;
          }
          if (
            typeof endedEpoch === "number" &&
            Number.isFinite(endedEpoch) &&
            endedEpoch !== nativePlaybackEpochRef.current
          ) {
            return;
          }
          notifyPlaybackEndedRef.current();
        });
      },
    });
  }, [usesNativePlayer, captureStreamRestartPosition, restartNativeHlsAtCurrentPosition, syncNativeSubtitles, updateOptimisticSeek]);

  useEffect(() => {
    if (!usesNativePlayer) return;
    return () => {
      if (nativeMidBufferDebounceRef.current) {
        clearTimeout(nativeMidBufferDebounceRef.current);
        nativeMidBufferDebounceRef.current = null;
      }
      document.documentElement.removeAttribute("data-native-video");
      raiseNativeWebOverlay();
      stopNativePlayback();
    };
  }, [usesNativePlayer]);

  useEffect(() => {
    setStreamGeneration(0);
    pendingStreamStartRef.current = null;
    streamRestartTargetsRef.current.clear();
    nativeBufferedEndRef.current = 0;
    scrubberBufferSeekRef.current = null;
    lastBufferedRangesKeyRef.current = "";
    setBufferedRanges([]);
    setForceRemux(false);
    nativeRemuxFallbackRef.current = false;
    nativeHlsRecoveryAttemptsRef.current = 0;
    midRebufferTimestampsRef.current = [];
    nativeMidBufferStartedAtRef.current = null;
    lastNativeUserSeekAtRef.current = null;
    clearPendingSkip();
    updateOptimisticSeek(null);
    cancelHoldScrub();
    nativePausedAtRef.current = null;
    nativeIsPlayingRef.current = false;
    nativePlaySessionRef.current = 0;
    nativePlaybackFailedRef.current = false;
    reportPlaybackBufferAhead(0);
    nativeAwaitingFreshEpochRef.current = usesNativePlayer;
    nativePaintTimeRef.current = 0;
    nativeErrorHandledSessionRef.current = 0;
    nativeSubtitlesSyncedSessionRef.current = -1;
    nativeSubtitleTimingKeyRef.current = null;
    nativeSubtitleSyncGenerationRef.current += 1;
    activeSubtitleRef.current = null;
    menuReturnFocusRef.current = null;
    setAudioMenuOpen(false);
    setSubtitleMenuOpen(false);
    setSubtitleAppearanceOpen(false);
    setQualityMenuOpen(false);
    setSubtitleSearchOpen(false);
    setChapterMenuOpen(false);
    selectedAudioTrackIndexRef.current = null;
    setSelectedAudioTrackIndex(null);
    setPlaybackAudioTrackIndex(null);
    setAudioRemuxRequired(false);
    panelOpenRef.current = false;
    clearSkipFeedback();
    setIsPlaying(false);
    nativePlayingPaintRef.current = null;
    nativeIsPlayingRef.current = false;
    clearHideControlsTimer();
    setShowControls(true);
    showControlsRef.current = true;
    pendingRevealFocusRef.current = "play";
    setPlaybackHasBegun(false);
    playbackHasBegunRef.current = false;
    playbackCompletedRef.current = false;
    qualityHandoffInFlightRef.current = false;
    pendingStopOutgoingStreamRef.current = null;
    setActiveVideoSlot("a");
    document.documentElement.removeAttribute("data-native-video");
    lastStableAbsoluteSecondsRef.current = 0;
    currentTimeRef.current = 0;
    setCurrentTime(0);
    setDuration(0);
    hlsStartOffsetRef.current = 0;
    setHlsStartOffset(0);
    if (usesNativePlayer) {
      raiseNativeWebOverlay();
    }
    return clearPendingSkip;
  }, [fileId, type, usesNativePlayer, clearHideControlsTimer, clearPendingSkip, clearSkipFeedback, updateOptimisticSeek, cancelHoldScrub]);

  useEffect(() => {
    const isPreparingPlayback = initialResumeSeconds === null || !streamInfo;
    if (!isPreparingPlayback && isPlaying && !buffering) {
      setPlaybackHasBegun(true);
      playbackHasBegunRef.current = true;
    }
  }, [initialResumeSeconds, streamInfo, isPlaying, buffering]);

  const blockingOverlayWasVisibleRef = useRef(false);
  useEffect(() => {
    if (blockingOverlayVisible) {
      blockingOverlayWasVisibleRef.current = true;
      clearHideControlsTimer();
      setShowControls(false);
      return;
    }
    if (blockingOverlayWasVisibleRef.current) {
      blockingOverlayWasVisibleRef.current = false;
      setShowControls(true);
      showControlsRef.current = true;
      pendingRevealFocusRef.current = "play";
      if (usesNativePlayer) raiseNativeWebOverlay();
      return;
    }
    if (
      !isPlaying && !buffering && !bufferingMidPlayback &&
      nativeMidBufferStartedAtRef.current === null &&
      !skipFeedbackRef.current && !holdScrubPreviewRef.current &&
      optimisticAbsoluteSecondsRef.current === null
    ) {
      setShowControls(true);
      showControlsRef.current = true;
    }
  }, [blockingOverlayVisible, isPlaying, buffering, bufferingMidPlayback, usesNativePlayer, clearHideControlsTimer, holdScrubPreviewRef]);

  useEffect(() => {
    if (!shouldCloseWatchMenusOnRebuffer()) return;
    if (!bufferingMidPlayback || !panelOpen) return;
    closeMenus();
  }, [bufferingMidPlayback, panelOpen, closeMenus]);

  useLayoutEffect(() => {
    document.documentElement.removeAttribute("data-native-video");
    if (!usesNativePlayer) return;
    // Hide ExoPlayer before paint. SurfaceView otherwise keeps the previous
    // episode on screen until the next file decodes.
    stopNativePlayback();
    raiseNativeWebOverlay();
  }, [fileId, type, usesNativePlayer]);

  useEffect(() => {
    if (!fileId || Number.isNaN(fileId)) return;

    let cancelled = false;
    setInitialResumeSeconds(null);
    setError(null);

    (usesNativePlayer
      ? Promise.resolve(null)
      : detectClientCapabilities({ platform: "tv" }))
      .then((capabilities) =>
        api.getStreamInfo(
          fileId,
          type === "movie" ? "movie" : "episode",
          capabilities,
        ),
      )
      .then((info: StreamInfo) => {
        if (cancelled || info.id !== fileId) return;
        const normalizedInfo: StreamInfo = info.transcode4KSupported === false
          ? {
              ...info,
              availableQualities: info.availableQualities.filter((option) => option !== "2160p"),
            }
          : info;
        setStreamInfo(normalizedInfo);
        if (normalizedInfo.posterPath) {
          setPosterPath(normalizedInfo.posterPath);
        }
        setAvailableQualities(normalizedInfo.availableQualities);
        setSourceHeight(normalizedInfo.height ?? null);
        setSourceWidth(normalizedInfo.width ?? null);
        setSourceDurationMs(normalizedInfo.durationMs ?? 0);
        setTranscodingEnabled(normalizedInfo.transcodingEnabled);
        const tracks = normalizedInfo.audioTracks ?? [];
        const preferredAudio = usesNativePlayer
          ? preferredNativeTvDirectAudioTrack(
              tracks,
              normalizedInfo.audioStreamIndex,
              profileDefaultLanguage,
            )
          : findPreferredLanguageAudioTrack(tracks, profileDefaultLanguage) ??
            tracks.find((track) => track.streamIndex === normalizedInfo.audioStreamIndex) ??
            tracks.find((track) => track.isDefault) ?? tracks[0] ?? null;
        selectedAudioTrackIndexRef.current = preferredAudio?.index ?? null;
        setSelectedAudioTrackIndex(preferredAudio?.index ?? null);
        setPlaybackAudioTrackIndex(preferredAudio?.index ?? null);
        setAudioTrackError(null);
        setAudioRemuxRequired(false);

        const itemType = type === "movie" ? "movie" : "episode";
        const session = resolveWatchSessionQuality(
          normalizedInfo,
          { itemType, itemId: fileId },
        );
        setQuality(session.quality);
        if (session.error) {
          setError(session.error);
        } else {
          setError(null);
        }

        const positionMs = normalizedInfo.watchProgress?.positionMs ?? 0;
        const durationMs = normalizedInfo.watchProgress?.durationMs ?? normalizedInfo.durationMs ?? 0;
        const resumeSeconds = resolveWatchInitialResumeSeconds({
          fromStart,
          routeStartSeconds,
          positionMs,
          durationMs,
        });
        if (fromStart) {
          void api.saveProgress({
            itemType: type,
            itemId: fileId,
            positionMs: 0,
            durationMs: durationMs || undefined,
          });
        }
        setInitialResumeSeconds(resumeSeconds);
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
  }, [fileId, type, routeStartSeconds, fromStart, usesNativePlayer, profileDefaultLanguage]);

  useEffect(() => {
    if (!fileId || Number.isNaN(fileId) || !mediaId) return;

    let cancelled = false;
    api
      .getMedia(parseInt(mediaId, 10), { force: true })
      .then((data) => {
        if (cancelled) return;
        const media = data as unknown as PlaybackMediaDetail;
        setMediaDetail(media);
        setTitle(buildPlaybackTitle(type, media, fileId));
        warmNextEpisodeArtwork(type, media, fileId);
        if (type === "episode") {
          for (const season of media.seasons ?? []) {
            for (const episode of season.episodes ?? []) {
              if (episode.id === fileId) {
                setPosterPath(episode.stillPath ?? media.posterPath ?? null);
                return;
              }
            }
          }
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

  useLayoutEffect(() => {
    videoRef.current =
      activeVideoSlot === "a" ? videoARef.current : stagingVideoRef.current;
  }, [activeVideoSlot]);

  useEffect(() => {
    if (usesNativePlayer) return;
    const videos = [videoARef.current, stagingVideoRef.current];
    const events = ["play", "pause", "ended", "emptied", "error"];
    const syncActivity = () => setAndroidWebVideoPlaying(videos.some((video) => (
      video && !video.paused && !video.ended && !video.error
    )));
    for (const video of videos) {
      for (const event of events) video?.addEventListener(event, syncActivity);
    }
    syncActivity();
    return () => {
      for (const video of videos) {
        for (const event of events) video?.removeEventListener(event, syncActivity);
      }
      setAndroidWebVideoPlaying(false);
    };
  }, [usesNativePlayer]);

  useEffect(() => {
    if (!fileId || Number.isNaN(fileId) || initialResumeSeconds === null || !streamInfo) {
      return;
    }
    if (
      streamInfo.id !== fileId ||
      streamInfo.type !== (type === "movie" ? "movie" : "episode")
    ) {
      return;
    }

    const playback = playbackStream;
    if (!playback.usingHls && playback.audioCompatNotice) {
      return;
    }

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
      relativeSeconds: currentTimeRef.current,
      stableAbsoluteSeconds: lastStableAbsoluteSecondsRef.current,
    });
    const stream = playbackStream;
    const usingHls = stream.usingHls;
    const qualityHandoff = qualityHandoffRef.current;
    qualityHandoffRef.current = false;

    if (wasUsingHlsRef.current && !usingHls && !qualityHandoff) {
      void api.stopStream(fileId, type).catch(() => {});
    }
    if (!qualityHandoff) {
      wasUsingHlsRef.current = usingHls;
    }

    if (usesNativePlayer) {
      setError(null);
      pendingHlsOffsetRef.current = usingHls ? startAt : 0;
      if (!qualityHandoff) {
        setBuffering(true);
        if (nativeMidBufferDebounceRef.current) {
          clearTimeout(nativeMidBufferDebounceRef.current);
          nativeMidBufferDebounceRef.current = null;
        }
        setBufferingMidPlayback(false);
        midRebufferTimestampsRef.current = [];
        nativeMidBufferStartedAtRef.current = null;
        webMidBufferingRef.current = false;

        hlsStartOffsetRef.current = pendingHlsOffsetRef.current;
        setHlsStartOffset(pendingHlsOffsetRef.current);
        setCurrentTime(usingHls || startAt <= 0 ? 0 : startAt);
      }
      lastStableAbsoluteSecondsRef.current = startAt;

      const requestedAudioTrackIndex = selectedAudioTrackIndexRef.current;
      const relativeUrl = usingHls
        ? api.streamUrl(
            fileId,
            type === "movie" ? "movie" : "episode",
            quality,
            startAt,
            streamGeneration,
            stream.hlsQuality,
            requestedAudioTrackIndex,
            burnSubtitleId,
          )
        : api.streamUrl(fileId, type === "movie" ? "movie" : "episode", "original");

      nativePlaySessionRef.current += 1;
      nativePlaybackFailedRef.current = false;
      reportPlaybackBufferAhead(0);
      nativeErrorHandledSessionRef.current = nativePlaySessionRef.current - 1;
      nativeSubtitlesSyncedSessionRef.current = -1;
      nativeSubtitleTimingKeyRef.current = null;
      nativeSubtitleSyncGenerationRef.current += 1;
      pendingUsingHlsRef.current = usingHls;
      pendingStopOutgoingStreamRef.current =
        qualityHandoff && wasUsingHlsRef.current && !usingHls
          ? { fileId, type: type === "movie" ? "movie" : "episode" }
          : null;

      applySubtitleStyles(readSubtitleStyles());
      nativeAwaitingFreshEpochRef.current = true;
      startNativePlayback({
        url: toAbsoluteMediaUrl(relativeUrl),
        title: titleRef.current || "MEDIA!",
        posterUrl: posterUrl ? toAbsoluteMediaUrl(posterUrl) : undefined,
        fileId,
        profileId: currentProfileId ?? undefined,
        itemType: type === "movie" ? "movie" : "episode",
        startSeconds: usingHls ? 0 : startAt,
        durationMs: sourceDurationMs || streamInfo.durationMs || 0,
        isHls: usingHls,
        isHdr: needsHdrToneMap(streamInfo.dynamicRange),
        dolbyVision: streamInfo.dynamicRange?.dolbyVision ?? false,
        subtitleUrl:
          activeSubtitle != null && activeSubtitleTrack?.kind !== "bitmap"
            ? toAbsoluteMediaUrl(api.subtitleUrl(activeSubtitle, usingHls ? startAt : 0))
            : undefined,
        handoff: qualityHandoff,
        sourceHeight: streamInfo.height ?? 0,
        sourceWidth: streamInfo.width ?? 0,
        sourceFps: streamInfo.fps ?? undefined,
        audioTrackIndex: requestedAudioTrackIndex ?? undefined,
        embeddedSubtitleIndex: !usingHls && nativeEmbeddedSubtitleOrdinal != null
          ? nativeEmbeddedSubtitleOrdinal
          : undefined,
      });
      applyNativePlaybackOverlayAlpha();

      progressInterval.current = setInterval(
        () => saveProgressRef.current(),
        PROGRESS_SAVE_MS,
      );

      return () => {
        if (progressInterval.current) clearInterval(progressInterval.current);
        saveProgressRef.current();
        if (qualityHandoffRef.current) return;
        stopNativePlayback();
      };
    }

    const video = videoRef.current ?? videoARef.current;
    if (!video) {
      return;
    }

    const url = usingHls
      ? api.streamUrl(
          fileId,
          type === "movie" ? "movie" : "episode",
          quality,
          startAt,
          streamGeneration,
          stream.hlsQuality,
          playbackAudioTrackIndex,
          burnSubtitleId,
        )
      : api.streamUrl(fileId, type === "movie" ? "movie" : "episode", "original");

    const sessionGen = streamGeneration;
    const onFatalError = () => {
      if (playbackFatalHandledRef.current === sessionGen) return;
      playbackFatalHandledRef.current = sessionGen;
      qualityHandoffInFlightRef.current = false;
      updateOptimisticSeek(null);
      setBuffering(false);
      setError("Playback failed. Try a lower quality from the settings menu.");
    };

    let cancelled = false;
    let webPlayback: ReturnType<typeof startWebPlayback> | null = null;
    let stopHandoffPoll: (() => void) | null = null;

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
            tv: true,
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
              const resumeIncoming = !outgoing.paused;
              incoming.muted = outgoing.muted;
              incoming.volume = outgoing.volume;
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
                void api.stopStream(fileId, type).catch(() => {});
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
    setBufferingMidPlayback(false);
    setBufferedRanges([]);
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

    void (async () => {
      try {
        const HlsConstructor = usingHls ? await loadHls() : undefined;
        if (cancelled) return;

        webPlayback = startWebPlayback({
          HlsConstructor,
          video,
          url,
          usingHls,
          startAt,
          tv: true,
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
      if (progressInterval.current) clearInterval(progressInterval.current);
      saveProgressRef.current();
      if (qualityHandoffRef.current) return;
      video.pause();
      video.removeAttribute("src");
      video.load();
      webPlayback?.cleanup();
      hlsRef.current = null;
    };
  }, [
    fileId,
    type,
    quality,
    playbackAudioTrackIndex,
    streamGeneration,
    initialResumeSeconds,
    streamInfo,
    usesNativePlayer,
    currentProfileId,
    forceRemux,
    playbackStream,
    applyNativePlaybackOverlayAlpha,
    updateOptimisticSeek,
  ]);

  useEffect(() => {
    if (!Number.isSafeInteger(fileId) || fileId <= 0) return;
    return () => {
      void api.stopStream(fileId, type).catch(() => {});
    };
  }, [fileId, type]);

  // Steady-cadence buffer status refresh — buffer events are sparse and stop
  // while paused, so poll video.buffered directly to keep the bar consistent.
  useEffect(() => {
    if (usesNativePlayer || !fileId || Number.isNaN(fileId)) return;
    const interval = setInterval(() => {
      updateBufferedPositionRef.current();
    }, 500);
    return () => clearInterval(interval);
  }, [fileId, usesNativePlayer]);

  useEffect(() => {
    activeSubtitleRef.current = activeSubtitle;
  }, [activeSubtitle]);

  useEffect(() => {
    if (!usesNativePlayer || !streamInfo || initialResumeSeconds === null || !fileId) {
      return;
    }

    void syncNativeSubtitles({ restartOnFailure: false });
  }, [
    activeSubtitle,
    usesNativePlayer,
    streamInfo,
    initialResumeSeconds,
    fileId,
    hlsStartOffset,
    streamGeneration,
    syncNativeSubtitles,
  ]);

  useEffect(() => {
    if (!usesNativePlayer || activeSubtitle == null) return;
    const interval = window.setInterval(() => {
      void syncNativeSubtitles({ restartOnFailure: false });
    }, 1_000);
    return () => window.clearInterval(interval);
  }, [activeSubtitle, syncNativeSubtitles, usesNativePlayer]);

  useEffect(() => {
    const onPageHide = (event: PageTransitionEvent) => {
      if (!fileId) return;
      if (!event.persisted) {
        void api.stopStream(fileId, type, { keepalive: true }).catch(() => {});
      }

      const durationMs = Math.floor(
        sourceDurationMs || (duration ? duration * 1000 : 0),
      );
      if (!durationMs) return;

      const liveSeconds = usingHlsRef.current
        ? hlsStartOffsetRef.current + currentTimeRef.current
        : currentTimeRef.current;
      // Same regression guard as saveProgress — never persist a spot behind
      // the last known-good position (HLS restarts can briefly report 0).
      const positionSeconds = Math.max(
        liveSeconds,
        lastStableAbsoluteSecondsRef.current,
      );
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
  }, [fileId, type, usingHlsPlayback, sourceDurationMs, duration]);

  const resumeAnchorSeconds =
    hlsStartOffset > 0 ? hlsStartOffset : (initialResumeSeconds ?? 0);
  const liveRelativeSeconds = usesNativePlayer ? currentTimeRef.current : currentTime;
  const playbackAbsoluteTime = getPlaybackAbsoluteSeconds({
    usingHls: usingHlsRef.current,
    hlsStartOffset: hlsStartOffsetRef.current,
    relativeSeconds: liveRelativeSeconds,
  });
  const absoluteCurrentTime =
    !playbackHasBegun &&
    scrubPreview === null &&
    optimisticAbsoluteSeconds === null &&
    resumeAnchorSeconds > 0 &&
    playbackAbsoluteTime < resumeAnchorSeconds - 1.5
      ? resumeAnchorSeconds
      : playbackAbsoluteTime;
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
  const progress =
    absoluteDurationMs > 0 ? (absoluteCurrentTime * 1000) / absoluteDurationMs * 100 : 0;
  const displayedAbsoluteTime =
    scrubPreview !== null && absoluteDurationMs > 0
      ? (scrubPreview / 100) * totalDurationSeconds
      : optimisticAbsoluteSeconds !== null
        ? optimisticAbsoluteSeconds
        : absoluteCurrentTime;
  const optimisticProgressPercent =
    optimisticAbsoluteSeconds !== null && absoluteDurationMs > 0
      ? ((optimisticAbsoluteSeconds * 1000) / absoluteDurationMs) * 100
      : null;
  const displayedProgress = scrubPreview ?? optimisticProgressPercent ?? progress;
  const skipPromptPosition = optimisticAbsoluteSeconds ?? absoluteCurrentTime;
  const introMarker = activeIntroMarker(playbackMarkers, skipPromptPosition);
  const skipPromptFaded = shouldFadeSkipIntroPrompt(
    introMarker,
    skipPromptPosition,
    totalDurationSeconds,
  );
  // Live playhead only — including scrubPreview here made OK/blur compare the
  // preview against itself, so the seek never committed.
  progressRef.current = optimisticProgressPercent ?? progress;
  showControlsRef.current = showControls;
  panelOpenRef.current = panelOpen;
  // Native onState owns currentTimeRef; don't clobber it with stale React state.
  if (!usesNativePlayer) {
    currentTimeRef.current = currentTime;
  }
  const toTimelinePercent = (seconds: number) =>
    absoluteDurationMs > 0
      ? Math.min(100, Math.max(0, ((seconds * 1000) / absoluteDurationMs) * 100))
      : 0;

  const seekToAbsolute = useCallback(
    (seconds: number, options?: { revealControls?: boolean }) => {
      clearPendingSkip();
      const video = videoRef.current;
      const plan = resolveTvSeekPlan({
        targetAbsoluteSeconds: seconds,
        totalDurationSeconds,
        usesNativePlayer,
        usingHls: usingHlsPlayback,
        hlsStartOffset: hlsStartOffsetRef.current,
        bufferedEndRelative: usesNativePlayer
          ? nativeBufferedEndRef.current
          : undefined,
        seekableEndRelative: video ? getVideoSeekableEnd(video) : undefined,
        videoReadyState: video?.readyState,
        hasWebVideo: Boolean(video),
      });
      if (plan.kind === "noop-no-duration" || plan.kind === "web-missing-video") return;
      const shouldReveal = options?.revealControls !== false;

      scrubberBufferSeekRef.current = {
        targetSeconds: plan.absoluteSeconds,
        previousNativeEpoch: plan.kind === "native-hls-restart"
          ? nativePlaybackEpochRef.current
          : undefined,
      };
      lastBufferedRangesKeyRef.current = "";
      setBufferedRanges([]);
      updateOptimisticSeek(plan.absoluteSeconds);
      lastStableAbsoluteSecondsRef.current = plan.absoluteSeconds;

      if (usesNativePlayer) {
        lastNativeUserSeekAtRef.current = Date.now();
        nativeMidBufferStartedAtRef.current = null;
      }

      if (plan.kind === "native-direct") {
        seekNativePlayback(plan.absoluteSeconds * 1000);
        setCurrentTime(plan.absoluteSeconds);
        if (shouldReveal) revealControls(true);
        return;
      }
      if (plan.kind === "native-hls-restart" || plan.kind === "web-hls-restart") {
        requestStreamRestartAt(plan.absoluteSeconds);
        setBuffering(true);
        if (shouldReveal) revealControls(true);
        return;
      }
      if (plan.kind === "native-hls-relative") {
        seekNativePlayback(plan.relativeSeconds * 1000);
        setCurrentTime(plan.relativeSeconds);
        if (shouldReveal) revealControls(true);
        return;
      }
      if (plan.kind === "web-direct") {
        if (video) video.currentTime = plan.absoluteSeconds;
        if (shouldReveal) revealControls(true);
        return;
      }
      if (plan.kind === "web-hls-relative") {
        if (video) video.currentTime = plan.relativeSeconds;
        setCurrentTime(plan.relativeSeconds);
        if (shouldReveal) revealControls(true);
      }
    },
    [
      usingHlsPlayback,
      totalDurationSeconds,
      revealControls,
      usesNativePlayer,
      requestStreamRestartAt,
      clearPendingSkip,
      updateOptimisticSeek,
    ],
  );

  seekToAbsoluteRef.current = seekToAbsolute;

  const readSkipPosition = useCallback(() => resolveSkipTargetAbsoluteSeconds({
    optimisticAbsoluteSeconds: pendingSkipTargetRef.current ?? optimisticAbsoluteSecondsRef.current,
    usingHls: usingHlsRef.current,
    hlsStartOffset: hlsStartOffsetRef.current,
    liveRelativeSeconds: usesNativePlayer ? currentTimeRef.current : (videoRef.current?.currentTime ?? 0),
    deltaSeconds: 0,
  }), [usesNativePlayer]);

  const skipRelative = useCallback((
    deltaSeconds: number,
    options?: { revealControls?: boolean },
  ) => {
    const video = videoRef.current;
    if (!(totalDurationSeconds > 0) || (!usesNativePlayer && !video)) return;
    const from = clampAbsoluteSeekSeconds(readSkipPosition(), totalDurationSeconds);
    const target = clampAbsoluteSeekSeconds(from + deltaSeconds, totalDurationSeconds);
    if (target === from) return;

    if (options?.revealControls === false) {
      const current = skipFeedbackRef.current;
      const next = {
        ...accumulateWatchSkipFeedback(current, target - from),
        nonce: (current?.nonce ?? 0) + 1,
      };
      skipFeedbackRef.current = next;
      setSkipFeedback(next);
    }

    // Seek immediately on the first press. Only the follow-up taps wait, so
    // they can share a seek without repeatedly interrupting a buffer refill.
    if (skipCoalesceTimerRef.current !== null) {
      clearTimeout(skipCoalesceTimerRef.current);
      pendingSkipTargetRef.current = target;
    } else {
      seekToAbsoluteRef.current(target, options);
    }
    skipCoalesceTimerRef.current = setTimeout(() => {
      skipCoalesceTimerRef.current = null;
      const pendingTarget = pendingSkipTargetRef.current;
      if (pendingTarget !== null) seekToAbsoluteRef.current(pendingTarget, options);
    }, WATCH_SKIP_COALESCE_MS);
  }, [totalDurationSeconds, usesNativePlayer, readSkipPosition]);

  const handleScrubCommit = useCallback(
    (value: number) => {
      scrubPreviewRef.current = null;
      setScrubPreview(null);
      if (totalDurationSeconds > 0) {
        seekToAbsolute((value / 100) * totalDurationSeconds);
      }
    },
    [seekToAbsolute, totalDurationSeconds],
  );

  const restartFromBeginning = useCallback(() => {
    if (!fileId || Number.isNaN(fileId)) return;
    const durationMs = sourceDurationMs || (duration ? duration * 1000 : 0);
    void api.saveProgress({
      itemType: type,
      itemId: fileId,
      positionMs: 0,
      durationMs: durationMs || undefined,
    });
    lastStableAbsoluteSecondsRef.current = 0;
    seekToAbsolute(0);
    revealControls(true);
  }, [fileId, type, sourceDurationMs, duration, seekToAbsolute, revealControls]);

  const commitScrubPreview = useCallback(() => {
    const preview = scrubPreviewRef.current;
    const decision = resolveScrubCommitDecision({
      previewPercent: preview,
      livePercent: progressRef.current,
      totalDurationSeconds,
    });
    if (decision === "commit" && preview !== null) {
      handleScrubCommit(preview);
      return true;
    }
    if (decision === "discard") {
      discardScrubPreview();
    }
    return false;
  }, [discardScrubPreview, handleScrubCommit, totalDurationSeconds]);

  const playPlayback = useCallback(() => {
    if (usesNativePlayer) {
      resumeNativeWithRecovery();
      revealControls(true);
      return;
    }

    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    }
    revealControls(true);
  }, [revealControls, usesNativePlayer, resumeNativeWithRecovery]);

  const pausePlayback = useCallback(() => {
    if (usesNativePlayer) {
      pauseNativePlayback();
      revealControls(false);
      return;
    }

    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
    }
    revealControls(false);
  }, [revealControls, usesNativePlayer]);

  const togglePlay = useCallback(() => {
    const playing = usesNativePlayer
      ? nativeIsPlayingRef.current
      : Boolean(videoRef.current && !videoRef.current.paused);

    // Mid-rebuffer reports isPlaying=false even though playWhenReady is true.
    // Treat that as "nudge resume" (re-prepare if idle) instead of a real pause.
    if (playing) {
      pausePlayback();
      return;
    }

    playPlayback();
  }, [pausePlayback, playPlayback, usesNativePlayer]);

  useEffect(() => {
    if (panelOpen) {
      clearHideControlsTimer();
      setShowControls(true);
      showControlsRef.current = true;
      return;
    }
    scheduleWatchChromeHide();
  }, [panelOpen, clearHideControlsTimer, scheduleWatchChromeHide]);

  useEffect(() => {
    if (isPlaying) {
      scheduleWatchChromeHide();
      return;
    }
    clearHideControlsTimer();
  }, [isPlaying, scheduleWatchChromeHide, clearHideControlsTimer]);

  useEffect(() => () => clearHideControlsTimer(), [clearHideControlsTimer]);

  useEffect(() => {
    if (!error) return;
    scrubberBufferSeekRef.current = null;
    updateOptimisticSeek(null);
  }, [error, updateOptimisticSeek]);

  useEffect(() => {
    const optimistic = optimisticAbsoluteSecondsRef.current;
    if (usesNativePlayer || optimistic === null) return;
    const liveAbsolute = getPlaybackAbsoluteSeconds({
      usingHls: usingHlsRef.current,
      hlsStartOffset: hlsStartOffsetRef.current,
      relativeSeconds: currentTime,
    });
    if (shouldClearOptimisticSeek(liveAbsolute, optimistic)) {
      updateOptimisticSeek(null);
    }
  }, [absoluteCurrentTime, optimisticAbsoluteSeconds, usesNativePlayer, currentTime, updateOptimisticSeek]);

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
      if (!usingHlsPlayback || usesNativePlayer) return;
      const video = videoRef.current;
      if (!video) return;
      catchUpHlsPlayback(video, hlsRef.current);
    },
  });

  const playbackBufferingRef = useRef(false);

  useVideoPlaybackEvents({
    videoRef,
    enabled: Boolean(fileId && !Number.isNaN(fileId) && !usesNativePlayer),
    usingHlsPlayback,
    hlsStartOffset,
    optimisticAbsoluteSeconds,
    mediaEpoch: currentPlaybackEpochRef.current,
    handlers: {
      onPlay: () => {
        setIsPlaying(true);
        if (!playbackHasBegunRef.current || showControlsRef.current) revealControls(true);
      },
      onPause: () => {
        if (videoRef.current?.getAttribute("data-buffer-gate") === "1") {
          return;
        }
        setIsPlaying(false);
        if (!skipFeedbackRef.current && !holdScrubPreviewRef.current &&
          optimisticAbsoluteSecondsRef.current === null) {
          revealControls(false);
        }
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
          notifyPlaybackEnded();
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
        const startedMidRebuffer = midPlayback && !webMidBufferingRef.current;
        webMidBufferingRef.current = midPlayback;
        playbackBufferingRef.current = nextBuffering || midPlayback;
        setBuffering(nextBuffering);
        setBufferingMidPlayback(midPlayback);
        // WebView (non-native) progressive: escalate clustered underruns to remux.
        if (
          startedMidRebuffer &&
          !usingHlsPlayback &&
          !nativeRemuxFallbackRef.current &&
          streamInfoRef.current?.transcodingEnabled &&
          isHlsVideoCopySupported(streamInfoRef.current.videoCodec)
        ) {
          const decision = recordMidPlaybackRebuffer(
            midRebufferTimestampsRef.current,
            Date.now(),
          );
          midRebufferTimestampsRef.current = decision.timestampsMs;
          if (decision.shouldEscalate) {
            nativeRemuxFallbackRef.current = true;
            setForceRemux(true);
            requestStreamRestartAt(captureStreamRestartPosition());
          }
        }
      },
      onSeekResolved: (actual) => {
        const optimistic = optimisticAbsoluteSecondsRef.current;
        if (optimistic !== null && shouldClearOptimisticSeek(actual, optimistic)) {
          updateOptimisticSeek(null);
        }
      },
    },
  });

  useEffect(() => {
    if (!audioMenuOpen && !subtitleMenuOpen && !subtitleAppearanceOpen && !qualityMenuOpen) return;
    const frame = requestAnimationFrame(() => focusFirstWatchMenuItem());
    return () => cancelAnimationFrame(frame);
  }, [audioMenuOpen, subtitleMenuOpen, subtitleAppearanceOpen, qualityMenuOpen]);

  useEffect(() => {
    if (!error) return;
    requestAnimationFrame(() => {
      const first = document.querySelector<HTMLElement>("[data-tv-watch-error] [data-tv-item]");
      if (first) focusTvItem(first);
    });
  }, [error]);

  const showPosterBackdrop = !playbackHasBegun && !error;
  const showMidPlaybackBuffering =
    bufferingMidPlayback && playbackHasBegun && !error && !countdown;
  const showBufferingBar = showMidPlaybackBuffering;
  const controlsVisible = (showControls || panelOpen) && !blockingOverlayVisible;
  const showTransportControls = Boolean(
    streamInfo && initialResumeSeconds !== null && !error && !countdown,
  );
  const canOpenChapters = showTransportControls && chapters.length > 0 && totalDurationSeconds > 0;
  const showHoldScrub = holdScrubPreview !== null &&
    !controlsVisible && showTransportControls && totalDurationSeconds > 0;

  const showIntroPrompt = !blockingOverlayVisible && !showLoadingOverlay && !subtitleSearchOpen;
  const introPromptVisible = showIntroPrompt && Boolean(introMarker) && !skipPromptFaded;
  introPromptVisibleRef.current = introPromptVisible;
  const seekBarVisible = showTransportControls && controlsVisible;

  useEffect(() => {
    if (error || serverOutageVisible || subtitleSearchOpen || seekBarVisible || showHoldScrub) {
      return;
    }
    const targetSelector = countdown
      ? "[data-tv-watch-next-episode] [data-tv-next-play]"
      : introPromptVisible
        ? '[data-tv-skip-prompt]:not([data-faded="true"]) [data-tv-skip-marker]'
        : null;
    if (!targetSelector) return;
    const frame = requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(targetSelector);
      if (target) focusTvItem(target);
    });
    return () => cancelAnimationFrame(frame);
  }, [
    introPromptVisible,
    serverOutageVisible,
    countdown?.episode.id,
    error,
    seekBarVisible,
    showHoldScrub,
    subtitleSearchOpen,
  ]);

  useEffect(() => {
    if (!blockingOverlayVisible) return;
    setShowControls(false);
    closeMenus();
    setSubtitleSearchOpen(false);
    cancelHoldScrub();
    clearPendingSkip();
    clearSkipFeedback();
    releaseWatchFocus();
  }, [blockingOverlayVisible, releaseWatchFocus, clearPendingSkip, clearSkipFeedback, cancelHoldScrub, closeMenus]);

  useEffect(() => {
    if (!skipFeedback) return;
    const timer = window.setTimeout(clearSkipFeedback, WATCH_SKIP_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [skipFeedback, clearSkipFeedback]);

  useEffect(() => {
    if (!controlsVisible || !showTransportControls) return;
    const intent = pendingRevealFocusRef.current;
    if (!intent) return;
    pendingRevealFocusRef.current = null;
    requestAnimationFrame(() => {
      if (intent === "play") {
        focusPlayControl();
      } else {
        focusScrubControl();
      }
    });
  }, [controlsVisible, showTransportControls, fileId, focusPlayControl, focusScrubControl]);

  const nativeWebOverlayRaised = nativeWebOverlayShouldRaise({
    controlsVisible,
    blockingOverlayVisible,
    showMidPlaybackBuffering: usesNativePlayer && showMidPlaybackBuffering,
    skipFeedbackVisible: Boolean(skipFeedback),
    skipPromptVisible: introPromptVisible,
    holdScrubVisible: showHoldScrub,
    nativePlaybackBegun: !usesNativePlayer || playbackHasBegun,
  });
  const hidePlaybackSubtitles = hideWebSubtitleOverlay({
    subtitleSearchOpen,
    usesNativePlayer,
  });

  useEffect(() => {
    if (!usesNativePlayer || !controlsVisible) return;
    const paintLivePosition = () => {
      const liveRelative = currentTimeRef.current;
      setCurrentTime((previous) =>
        Math.abs(previous - liveRelative) >= 0.25 ? liveRelative : previous,
      );
      const optimistic = optimisticAbsoluteSecondsRef.current;
      if (optimistic !== null) {
        const liveAbsolute = getPlaybackAbsoluteSeconds({
          usingHls: usingHlsRef.current,
          hlsStartOffset: hlsStartOffsetRef.current,
          relativeSeconds: liveRelative,
        });
        if (shouldClearOptimisticSeek(liveAbsolute, optimistic)) {
          updateOptimisticSeek(null);
        }
      }
    };
    paintLivePosition();
    const interval = window.setInterval(paintLivePosition, 250);
    return () => window.clearInterval(interval);
  }, [usesNativePlayer, controlsVisible, updateOptimisticSeek]);

  useLayoutEffect(() => {
    if (!usesNativePlayer) return;
    // Skip feedback and seek previews can be visible with the controls hidden.
    // Debounce hide so brief focus blips don't thrash WebView compositing.
    if (nativeWebOverlayRaised) {
      raiseNativeWebOverlay();
      return;
    }
    // Keep the native overlay up through the intro button's CSS fade.
    const timer = window.setTimeout(() => setNativeWebOverlayAlpha(0), skipPromptFaded ? 240 : 120);
    return () => window.clearTimeout(timer);
  }, [usesNativePlayer, nativeWebOverlayRaised, skipPromptFaded]);

  const timelinePreviewPercent = scrubPreview ?? optimisticProgressPercent ?? progress;
  const timelinePreviewMs =
    totalDurationSeconds > 0
      ? (timelinePreviewPercent / 100) * totalDurationSeconds * 1000
      : 0;
  const showScrubPreview =
    showTransportControls &&
    scrubPreview !== null &&
    totalDurationSeconds > 0;

  // Match desktop's thumbnail size; TVs are viewed from a distance, so the
  // larger preview reads better. 4K can afford a bit more.
  const seekPreviewMaxWidth = isTv4KClient() ? 256 : 224;

  const controlIconButtonClassName = "watch-control-btn shrink-0";
  const playControlButtonClassName = "watch-control-btn watch-control-btn--play shrink-0";
  const controlLabelButtonClassName = "watch-control-btn watch-control-btn--label shrink-0";
  const selectedSubtitle = activeSubtitleTrack;
  const subtitleStatus = selectedSubtitle ? formatSubtitleLabel(selectedSubtitle) : activeSubtitle === null ? "Off" : "On";
  const audioStatus = activeAudioTrack ? formatAudioTrackShortLabel(activeAudioTrack) : "Audio";
  const watchDrawerOpen = audioMenuOpen || subtitleMenuOpen || subtitleAppearanceOpen;
  const watchDrawerTitle = audioMenuOpen ? "Audio" : subtitleAppearanceOpen ? "Appearance" : "Subtitles";
  const watchDrawerDescription = audioMenuOpen
    ? `${audioTracks.length} available ${audioTracks.length === 1 ? "mix" : "mixes"}`
    : subtitleAppearanceOpen
      ? "Subtitle style"
      : subtitles.length > 0
        ? `${subtitles.length} available ${subtitles.length === 1 ? "track" : "tracks"}`
        : "Choose a track";
  const watchDrawerCurrent = audioMenuOpen
    ? audioStatus
    : subtitleAppearanceOpen
      ? undefined
      : subtitleStatus;
  const watchDrawerTabs: TvWatchDrawerTab[] = [
    ...(hasAlternateAudio ? [{
      id: "audio",
      label: "Audio",
      icon: <AudioLines />,
      selected: audioMenuOpen,
      onSelect: () => showWatchDrawerTab("audio"),
    }] : []),
    {
      id: "subtitles",
      label: "Subtitles",
      icon: <Captions />,
      selected: subtitleMenuOpen,
      onSelect: () => showWatchDrawerTab("subtitles"),
    },
    {
      id: "appearance",
      label: "Appearance",
      icon: <span className="tv-watch-drawer-tab-aa">Aa</span>,
      selected: subtitleAppearanceOpen,
      onSelect: () => showWatchDrawerTab("appearance"),
    },
  ];
  const skipBackSeconds = -watchSkipDeltaSeconds("skip-back");
  const skipForwardSeconds = watchSkipDeltaSeconds("skip-forward");

  const handleWatchBack = useCallback((): boolean => {
    if (cancelHoldScrub()) return true;
    const action = resolveWatchBackAction({
      countdown: Boolean(countdown),
      subtitleSearchOpen,
      subtitleAppearanceOpen,
      panelOpen,
      controlsVisible,
    });
    if (action === "cancel-countdown") {
      cancelCountdown();
      releaseWatchFocus();
      return true;
    }
    if (action === "search-to-menu") {
      // Return to the subtitle menu — not the bare video.
      setSubtitleSearchOpen(false);
      setAudioMenuOpen(false);
      setSubtitleMenuOpen(true);
      return true;
    }
    if (action === "close-panel") {
      closeMenus();
      revealControls(false);
      return true;
    }
    if (action === "hide-chrome") {
      hideWatchChrome();
      return true;
    }
    exitWatch();
    return true;
  }, [
    countdown,
    cancelCountdown,
    releaseWatchFocus,
    exitWatch,
    subtitleSearchOpen,
    subtitleAppearanceOpen,
    panelOpen,
    closeMenus,
    revealControls,
    hideWatchChrome,
    controlsVisible,
    cancelHoldScrub,
  ]);

  useLayoutEffect(() => registerWatchBackHandler(handleWatchBack), [handleWatchBack]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent, tracksRelease = watchKeyTracksRelease(e)) => {
      if (isWatchTextInputKeyTarget(e.target)) {
        return;
      }
      // Native injects onto window. Spatial nav capture preventDefault +
      // redispatch; ignore that original keydown if it still reaches us.
      if (e.defaultPrevented) {
        return;
      }

      const active = getWatchPlayerFocusedItem();
      const activeSkipPrompt = active?.closest<HTMLElement>("[data-tv-skip-prompt]");

      if (activeSkipPrompt) {
        if (isWatchConfirmKey(e.key)) {
          e.preventDefault();
          activeSkipPrompt.querySelector<HTMLButtonElement>("[data-tv-skip-marker]")?.click();
          return;
        }
        if (
          e.key === "ArrowLeft" ||
          e.key === "ArrowRight" ||
          (e.key === "ArrowUp" && controlsVisible)
        ) {
          e.preventDefault();
          return;
        }
      }

      if (isWatchBackKey(e.key)) {
        e.preventDefault();
        handleWatchBack();
        return;
      }

      if (subtitleSearchOpen) {
        scheduleWatchChromeHide();
        return;
      }

      if (!blockingOverlayVisible) {
        const mediaIntent = watchMediaKeyIntent(e.key);
        if (mediaIntent === "play") {
          e.preventDefault();
          playPlayback();
          return;
        }
        if (mediaIntent === "pause") {
          e.preventDefault();
          pausePlayback();
          return;
        }
        if (mediaIntent === "toggle") {
          e.preventDefault();
          togglePlay();
          return;
        }
      }

      if (panelOpen) {
        scheduleWatchChromeHide();
        return;
      }

      if (countdown && active?.closest("[data-tv-watch-next-episode]")) {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          const overlay = active.closest<HTMLElement>("[data-tv-watch-next-episode]");
          const row = overlay?.querySelector<HTMLElement>("[data-tv-row]");
          const next = moveWatchTransportFocus(
            getWatchTransportFocusItems(row ?? null),
            active,
            e.key === "ArrowLeft" ? "left" : "right",
          );
          if (next) focusTvItem(next);
        }
        return;
      }

      if (blockingOverlayVisible) return;

      if (!controlsVisible) {
        const hiddenArrow = watchHiddenChromeArrowIntent({
          key: e.key,
          showTransportControls,
        });
        if (hiddenArrow === "reveal-play") {
          e.preventDefault();
          revealControls(false, true);
          return;
        }
        if (hiddenArrow === "skip-back" || hiddenArrow === "skip-forward") {
          e.preventDefault();
          if (isWatchRemoteSkipArrowKey(e.key)) {
            if (tracksRelease) {
              beginHoldScrub({
                key: e.key,
                repeat: e.repeat,
                durationSeconds: totalDurationSeconds,
                readPlayhead: readSkipPosition,
                onPreviewStart: clearSkipFeedback,
              });
              return;
            }
            skipRelative(watchSkipDeltaSeconds(hiddenArrow), { revealControls: false });
            return;
          }
          skipRelative(watchSkipDeltaSeconds(hiddenArrow));
          revealControls(true);
          return;
        }
      }

      if (controlsVisible) {
        scheduleWatchChromeHide();
      }

      if (active?.hasAttribute("data-tv-watch-scrub")) {
        const scrubIntent = watchScrubKeyIntent(e.key);
        if (scrubIntent === "commit") {
          e.preventDefault();
          commitScrubPreview();
          return;
        }
        if (scrubIntent === "nudge-back" || scrubIntent === "nudge-forward") {
          e.preventDefault();
          setScrubPreview((current) =>
            nudgeScrubPreviewPercent({
              currentPreview: current,
              displayedProgress,
              direction: scrubIntent === "nudge-back" ? "back" : "forward",
              totalDurationSeconds,
            }),
          );
          return;
        }
      }

      if (
        showTransportControls &&
        controlsVisible &&
        !active?.hasAttribute("data-tv-watch-scrub")
      ) {
        const transportArrow = watchVisibleTransportArrowIntent(e.key);
        if (transportArrow === "skip-back" || transportArrow === "skip-forward") {
          e.preventDefault();
          skipRelative(watchSkipDeltaSeconds(transportArrow));
          return;
        }
        if (transportArrow === "move-focus") {
          e.preventDefault();
          const row = document.querySelector<HTMLElement>("[data-tv-watch-transport-row]");
          const items = getWatchTransportFocusItems(row);
          const next = moveWatchTransportFocus(
            items,
            active,
            e.key === "ArrowLeft" ? "left" : "right",
          );
          if (next) focusTvItem(next);
          return;
        }
      }

      if (isWatchConfirmKey(e.key)) {
        if (active?.hasAttribute("data-tv-item")) return;
        e.preventDefault();
        togglePlay();
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
        return;
      }

      const isNavigationKey =
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "MediaRewind" ||
        e.key === "MediaFastForward";

      const verticalIntent = watchChromeVerticalArrowIntent({
        key: e.key,
        controlsVisible,
        focusOnScrub: Boolean(active?.hasAttribute("data-tv-watch-scrub")),
        focusOnTransport: Boolean(active?.closest("[data-tv-watch-transport-row]")),
        focusOnSkip: Boolean(activeSkipPrompt),
        skipPromptVisible: introPromptVisible,
      });
      if (verticalIntent === "focus-play") {
        e.preventDefault();
        // Overlay can be 0 while React still thinks chrome is visible — raise it
        // so Up/Down actually show the bar instead of moving invisible focus.
        revealControls(false, false);
        const play = playButtonRef.current;
        if (play) {
          focusTvItem(play);
          return;
        }
        revealControls(false, true);
        return;
      }
      if (verticalIntent === "reveal-and-focus-play") {
        e.preventDefault();
        revealControls(false, true);
        return;
      }
      if (verticalIntent === "focus-scrub") {
        e.preventDefault();
        revealControls(false, false);
        const scrub = document.querySelector<HTMLElement>("[data-tv-watch-scrub]");
        if (scrub) {
          focusTvItem(scrub);
        }
        return;
      }
      if (verticalIntent === "focus-skip") {
        e.preventDefault();
        revealControls(false, false);
        const skip = document.querySelector<HTMLElement>(
          '[data-tv-skip-prompt]:not([data-faded="true"]) [data-tv-skip-marker]',
        );
        if (skip) {
          focusTvItem(skip);
        }
        return;
      }
      if (verticalIntent === "consume") {
        e.preventDefault();
        revealControls(false, false);
        return;
      }

      if (
        controlsVisible &&
        !panelOpen &&
        !subtitleSearchOpen &&
        !active?.closest("[data-tv-watch-controls]") &&
        !active?.hasAttribute("data-tv-watch-scrub")
      ) {
        if (isNavigationKey) {
          e.preventDefault();
          revealControls(false, true);
          return;
        }
      }

      if (active?.closest("[data-tv-watch-controls]")) return;
    };

    const onRemoteKey = (event: Event) => {
      const detail = (event as CustomEvent<WatchRemoteKeyDetail>).detail;
      if (!detail?.key) return;
      onKeyDown(
        new KeyboardEvent("keydown", { key: detail.key, repeat: detail.repeat, bubbles: true, cancelable: true }),
        detail.tracksRelease,
      );
    };

    const onKeyUp = (e: WatchRemoteKeyboardEvent) => {
      if (!isWatchRemoteSkipArrowKey(e.key) || !watchKeyTracksRelease(e)) return;
      const result = releaseHoldScrub(e.key, e.mediaRemoteCanceled === true);
      if (!result || blockingOverlayVisible || controlsVisible || !showTransportControls) return;
      e.preventDefault();
      if (result.kind === "tap") {
        skipRelative(watchSkipDeltaSeconds(e.key === "ArrowLeft" ? "skip-back" : "skip-forward"), {
          revealControls: false,
        });
      } else {
        seekToAbsoluteRef.current(result.targetSeconds, { revealControls: false });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener(TV_WATCH_REMOTE_KEY_EVENT, onRemoteKey);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener(TV_WATCH_REMOTE_KEY_EVENT, onRemoteKey);
    };
  }, [
    togglePlay,
    playPlayback,
    pausePlayback,
    skipRelative,
    beginHoldScrub,
    releaseHoldScrub,
    readSkipPosition,
    clearSkipFeedback,
    commitScrubPreview,
    handleWatchBack,
    panelOpen,
    subtitleSearchOpen,
    closeMenus,
    revealControls,
    scheduleWatchChromeHide,
    blockingOverlayVisible,
    controlsVisible,
    showTransportControls,
    totalDurationSeconds,
    displayedProgress,
    focusScrubControl,
  ]);

  useEffect(() => {
    if (!controlsVisible && !panelOpen) {
      releaseWatchFocus();
    }
  }, [controlsVisible, panelOpen, releaseWatchFocus]);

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
          <p className="text-muted-foreground">Invalid playback URL</p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-tv-watch-player=""
      data-tv-watch-chrome={controlsVisible ? "visible" : "hidden"}
      className={cn(
        "fixed inset-0 z-40 bg-black",
        // Stay opaque until native playback has begun so media→watch does not
        // flash a transparent shell over the Activity.
        usesNativePlayer && playbackHasBegun && "bg-transparent",
      )}
      onMouseMove={() => {
        if (!blockingOverlayVisible) revealControls(true, true);
      }}
      onClick={() => {
        if (!blockingOverlayVisible) revealControls(true, true);
      }}
    >
      {/* Video stage — full-screen picture; controls overlay top/bottom */}
      <div
        data-tv-watch-video-stage=""
        inert={panelOpen}
        className="relative h-full w-full bg-transparent"
      >
        <PlaybackPosterBackdrop
          previewUrl={previewUrl}
          posterUrl={posterUrl}
          visible={showPosterBackdrop}
          transparentBackground={usesNativePlayer}
        />
        <div
          ref={focusSinkRef}
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none absolute h-px w-px overflow-hidden opacity-0 outline-none focus:outline-none"
        />
        {!usesNativePlayer && (
          <>
          <video
            ref={attachVideoA}
            tabIndex={-1}
            className={cn(
              "media-subtitles absolute inset-0 z-[2] h-full w-full outline-none focus:outline-none",
              videoDisplayModeClass(videoDisplayMode),
              needsTvSdUpscaleSoftening(sourceHeight, sourceWidth) &&
                "tv-sd-upscale-soften",
              activeVideoSlot !== "a" && "pointer-events-none opacity-0",
            )}
            controls={false}
            playsInline
            preload={streamInfo ? "auto" : "metadata"}
            onClick={(e) => {
              e.stopPropagation();
              if (panelOpen) {
                closeMenus();
                return;
              }
              togglePlay();
            }}
          />
          <video
            ref={attachStagingVideo}
            tabIndex={-1}
            aria-hidden={activeVideoSlot !== "b"}
            className={cn(
              "media-subtitles absolute inset-0 z-[2] h-full w-full outline-none focus:outline-none",
              videoDisplayModeClass(videoDisplayMode),
              needsTvSdUpscaleSoftening(sourceHeight, sourceWidth) &&
                "tv-sd-upscale-soften",
              activeVideoSlot !== "b" && "pointer-events-none opacity-0",
            )}
            controls={false}
            playsInline
            preload="auto"
            onClick={(e) => {
              e.stopPropagation();
              if (panelOpen) {
                closeMenus();
                return;
              }
              togglePlay();
            }}
          />
          </>
        )}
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
        {!usesNativePlayer && subtitleError && (
          <SubtitleLoadNotice
            message={subtitleError}
            onDismiss={clearSubtitleError}
            className="absolute bottom-28 left-1/2 z-30 w-[min(28rem,calc(100%-3rem))] -translate-x-1/2"
          />
        )}
        {showLoadingOverlay && (
          <PlaybackStartupOverlay
            preparing={isPreparing}
            buffering={bufferingMidPlayback}
            hlsQuality={usingHlsPlayback ? (playbackStream.hlsQuality ?? quality) : undefined}
            transparentBackground={usesNativePlayer}
          />
        )}

        {showBufferingBar && <div className="watch-buffering-bar" aria-hidden="true" />}

        {showMidPlaybackBuffering && !controlsVisible && !panelOpen && !showHoldScrub && (
          <div
            className="pointer-events-none absolute inset-0 z-[15] flex flex-col justify-end"
            aria-live="polite"
            aria-label="Buffering"
          >
            <div className="flex flex-col items-center gap-3 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] pt-8">
              <div className="watch-status-chip text-sm">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Buffering...
              </div>
              {showTransportControls && totalDurationSeconds > 0 && (
                <div className="w-full max-w-3xl">
                  <TvWatchScrubTrack
                    bufferedRanges={bufferedRanges}
                    progress={displayedProgress}
                    bufferingMidPlayback={bufferingMidPlayback}
                    toTimelinePercent={toTimelinePercent}
                    durationSeconds={totalDurationSeconds}
                    optimisticSeek={optimisticAbsoluteSeconds !== null}
                    markers={playbackMarkers}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {showHoldScrub && holdScrubPreview && (
          <TvWatchHoldScrub
            preview={holdScrubPreview}
            durationSeconds={totalDurationSeconds}
            cue={lookupCue(holdScrubPreview.targetSeconds * 1000)}
            spriteUrl={thumbnails?.spriteUrl ?? null}
            maxThumbWidth={seekPreviewMaxWidth}
          />
        )}

        {skipFeedback && !showHoldScrub && !controlsVisible && !blockingOverlayVisible ? (
          <WatchSkipFeedbackBadge
            direction={skipFeedback.direction}
            seconds={skipFeedback.seconds}
            nonce={skipFeedback.nonce}
          />
        ) : null}

        <PlaybackSkipPrompt
          tv
          raised={controlsVisible}
          marker={showIntroPrompt ? introMarker : null}
          faded={skipPromptFaded}
          onSkip={(marker) => {
            seekToAbsolute(
              playbackMarkerSkipTargetSeconds(marker, totalDurationSeconds),
              { revealControls: controlsVisible },
            );
            releaseWatchFocus();
          }}
        />

        {countdown && countdownLabel && (
          <NextEpisodeCountdownOverlay
            countdown={countdown}
            label={countdownLabel}
            seriesTitle={mediaDetail?.title}
            fallbackArt={mediaDetail?.fanartBackdropPath ?? mediaDetail?.backdropPath ?? mediaDetail?.posterPath}
            tv
            onCancel={handleWatchBack}
            onPlayNow={playNextEpisodeNow}
          />
        )}

        {error && (
          <div
            data-tv-watch-error=""
            role="alertdialog"
            aria-label="Playback error"
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/85 px-8"
          >
            <div className="max-w-lg text-center">
              <p className="mb-6 text-lg text-red-400">{error}</p>
              <div data-tv-row="" className="flex flex-wrap items-center justify-center gap-3">
                {quality !== "original" && (
                  <TvFocusButton
                    onClick={() => changeQuality("original")}
                    className="rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground"
                  >
                    Try Original
                  </TvFocusButton>
                )}
                {transcodingEnabled &&
                  resolveFallbackQuality(
                    quality,
                    availableQualities,
                    playbackStream.hlsQuality,
                    sourceHeight,
                    sourceWidth,
                  ) && (
                    <TvFocusButton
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
                      className="rounded-xl bg-primary px-6 py-3 font-semibold text-primary-foreground"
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
                    </TvFocusButton>
                  )}
              </div>
            </div>
          </div>
        )}

        {/* Top chrome overlays the video while controls are visible */}
        {controlsVisible && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20">
            <div
              data-tv-watch-top-chrome=""
              className={cn(
                "pointer-events-auto pb-4 pt-5",
                usesNativePlayer
                  ? "bg-transparent"
                  : "watch-chrome-top",
              )}
            >
              <div
                data-tv-row=""
                data-tv-content-row=""
                data-tv-watch-controls=""
                className="flex items-center gap-2 py-0.5"
              >
                <div className="min-w-0">
                  <p className="watch-title truncate text-base">
                    {title || "Playing"}
                  </p>
                  <p className="watch-meta mt-0.5 truncate">
                    {qualityLabel(quality, sourceHeight, sourceWidth)}
                    {formatDynamicRangeChromeSuffix(streamInfo?.dynamicRange)}
                    {activeSubtitle !== null && ` · Subtitles: ${subtitleStatus}`}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Bottom chrome overlays the video — keeps the picture full-screen */}
        {showTransportControls && controlsVisible && (
          <div
            data-tv-watch-bottom-chrome=""
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20"
          >
            <div className="watch-chrome-bottom pointer-events-auto">
              <div className="group/watch-scrub relative mb-3.5 flex items-center gap-4 overflow-visible">
                <div
                  data-tv-row=""
                  data-tv-content-row=""
                  data-tv-watch-controls=""
                  data-tv-watch-scrub-row=""
                  className="relative min-w-0 flex-1 overflow-visible"
                >
                  {showScrubPreview && (
                    <SeekPreviewTooltip
                      variant="floating"
                      maxThumbWidth={seekPreviewMaxWidth}
                      percent={timelinePreviewPercent}
                      timeMs={timelinePreviewMs}
                      chapterTitle={chapters[activeWatchChapterIndex(chapters, timelinePreviewMs)]?.title}
                      cue={lookupCue(timelinePreviewMs)}
                      spriteUrl={thumbnails?.spriteUrl ?? null}
                    />
                  )}
                  <div className="tv-watch-scrub-slot relative">
                    <TvWatchScrubTrack
                      bufferedRanges={bufferedRanges}
                      progress={displayedProgress}
                      previewPercent={scrubPreview}
                      bufferingMidPlayback={bufferingMidPlayback}
                      toTimelinePercent={toTimelinePercent}
                      durationSeconds={totalDurationSeconds}
                      optimisticSeek={
                        scrubPreview !== null || optimisticAbsoluteSeconds !== null
                      }
                      chapters={chapters}
                      activeChapterIndex={currentChapterIndex}
                      markers={playbackMarkers}
                    />
                    <TvFocusButton
                      ref={scrubButtonRef}
                      data-tv-watch-scrub=""
                      aria-label="Progress"
                      onClick={() => {
                        commitScrubPreview();
                      }}
                      onFocus={() => setScrubPreview(displayedProgress)}
                      onBlur={() => {
                        discardScrubPreview();
                      }}
                      className="absolute inset-0 z-[3] border-2 border-transparent bg-transparent p-0"
                    />
                  </div>
                </div>

                <span className="watch-scrub-time shrink-0 font-mono tabular-nums">
                  {formatDuration(displayedAbsoluteTime * 1000)}
                  {totalDurationSeconds > 0 && (
                    <>
                      <span className="text-white/60"> / </span>
                      {formatDuration(totalDurationSeconds * 1000)}
                    </>
                  )}
                </span>
              </div>

              <div
                data-tv-row=""
                data-tv-content-row=""
                data-tv-watch-controls=""
                data-tv-watch-transport-row=""
                className="relative flex flex-wrap items-center justify-between"
              >
                <div className="flex items-center">
                  <TvFocusButton
                    variant="watch"
                    onClick={restartFromBeginning}
                    aria-label={START_FROM_BEGINNING_LABEL}
                    className={controlIconButtonClassName}
                  >
                    <TvWatchIcon icon="restart" />
                  </TvFocusButton>

                  <TvFocusButton
                    variant="watch"
                    onClick={() => skipRelative(-skipBackSeconds)}
                    aria-label={`Back ${skipBackSeconds} seconds`}
                    className={controlIconButtonClassName}
                  >
                    <TvWatchIcon icon="back" seconds={skipBackSeconds} />
                  </TvFocusButton>

                  <TvFocusButton
                    ref={playButtonRef}
                    variant="watch"
                    onClick={togglePlay}
                    className={playControlButtonClassName}
                    aria-label={bufferingMidPlayback ? "Buffering" : isPlaying ? "Pause" : "Play"}
                  >
                    <TvWatchIcon icon={bufferingMidPlayback ? "buffering" : isPlaying ? "pause" : "play"} />
                  </TvFocusButton>

                  <TvFocusButton
                    variant="watch"
                    onClick={() => skipRelative(skipForwardSeconds)}
                    aria-label={`Forward ${skipForwardSeconds} seconds`}
                    className={controlIconButtonClassName}
                  >
                    <TvWatchIcon icon="forward" seconds={skipForwardSeconds} />
                  </TvFocusButton>
                  {canOpenChapters && (
                    <TvFocusButton
                      variant="watch"
                      aria-label="Chapters"
                      aria-haspopup="dialog"
                      aria-expanded={chapterMenuOpen}
                      className={controlLabelButtonClassName}
                      onClick={(event) => {
                        menuReturnFocusRef.current = event.currentTarget;
                        closeMenus();
                        setChapterMenuOpen(true);
                        revealControls(false);
                      }}
                    >
                      <TvWatchIcon icon="chapters" />
                      <span className="watch-control-label">Chapters</span>
                    </TvFocusButton>
                  )}
                </div>

                <div className="ml-auto flex shrink-0 items-center">
                  <VideoDisplayModeButton
                    variant="tv"
                    mode={videoDisplayMode}
                    onCycle={cycleVideoDisplayModeSetting}
                    className={controlIconButtonClassName}
                  />

                  {hasAlternateAudio && (
                    <TvFocusButton
                      variant="watch"
                      selected={alternateAudioActive}
                      aria-label={`Audio: ${audioStatus}`}
                      aria-haspopup="dialog"
                      aria-expanded={audioMenuOpen}
                      onClick={(event) => {
                        if (audioMenuOpen) {
                          closeMenus();
                        } else {
                          menuReturnFocusRef.current = event.currentTarget;
                          closeMenus();
                          setAudioMenuOpen(true);
                        }
                        revealControls(false);
                      }}
                      className={controlIconButtonClassName}
                    >
                      <TvWatchIcon icon="audio" />
                    </TvFocusButton>
                  )}

                  <div>
                    <TvFocusButton
                      variant="watch"
                      selected={activeSubtitle !== null}
                      aria-label={`Subtitles: ${subtitleStatus}`}
                      aria-haspopup="dialog"
                      aria-expanded={subtitleMenuOpen}
                      onClick={(event) => {
                        if (subtitleMenuOpen) {
                          closeMenus();
                        } else {
                          menuReturnFocusRef.current = event.currentTarget;
                          closeMenus();
                          setSubtitleMenuOpen(true);
                        }
                        revealControls(false);
                      }}
                      className={controlIconButtonClassName}
                    >
                      <TvWatchIcon icon="subtitles" />
                    </TvFocusButton>
                  </div>

                  <div>
                    <TvFocusButton
                      variant="watch"
                      aria-label={`Quality: ${qualityLabel(quality, sourceHeight, sourceWidth)}`}
                      aria-haspopup="dialog"
                      aria-expanded={qualityMenuOpen}
                      onClick={(event) => {
                        if (qualityMenuOpen) {
                          closeMenus();
                        } else {
                          menuReturnFocusRef.current = event.currentTarget;
                          closeMenus();
                          setQualityMenuOpen(true);
                        }
                        revealControls(false);
                      }}
                      disabled={!transcodingEnabled && quality === "original"}
                      className={controlLabelButtonClassName}
                    >
                      <TvWatchIcon icon="quality" />
                      <span className="watch-control-label">
                        {qualityLabel(quality, sourceHeight, sourceWidth)}
                      </span>
                    </TvFocusButton>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {watchDrawerOpen && (
        <TvWatchDrawer
          title={watchDrawerTitle}
          description={watchDrawerDescription}
          currentLabel={watchDrawerCurrent}
          tabs={watchDrawerTabs}
          leading={subtitleAppearanceOpen ? (
            <TvSubtitleAppearancePreview nativePlayback={usesNativePlayer} />
          ) : undefined}
          onDismiss={closeMenus}
          footer={subtitleMenuOpen && (opensubtitlesConfigured || wyzieConfigured) ? (
            <TvFocusButton
              variant="default"
              onClick={() => {
                closeMenus();
                setSubtitleSearchOpen(true);
              }}
              className="tv-watch-drawer-action"
            >
              <Search aria-hidden="true" />
              <span>Search subtitles online</span>
            </TvFocusButton>
          ) : undefined}
        >
          {audioMenuOpen ? (
            <TvWatchMenuList className="tv-watch-drawer-list">
              {availableAudioTracks.map((track) => {
                const selected = activeAudioTrack?.index === track.index;
                return (
                  <TvWatchOption
                    key={track.index}
                    code={audioTrackCode(track)}
                    title={formatAudioTrackLanguage(track)}
                    detail={formatAudioTrackDetail(track)}
                    badge={audioTrackRole(track) ?? undefined}
                    selected={selected}
                    disabled={!canSwitchAudio && !selected}
                    onClick={() => changeAudioTrack(track.index)}
                  />
                );
              })}
              {audioTrackError ? (
                <p role="alert" className="tv-watch-drawer-error">{audioTrackError}</p>
              ) : null}
              {!canSwitchAudio ? (
                <p className="tv-watch-drawer-note">
                  Enable transcoding to switch between audio tracks.
                </p>
              ) : null}
            </TvWatchMenuList>
          ) : subtitleAppearanceOpen ? (
            <TvSubtitleAppearancePanel nativePlayback={usesNativePlayer} hidePreview />
          ) : (
            <TvWatchMenuList className="tv-watch-drawer-list">
              {subtitleListError ? (
                <p className="tv-watch-drawer-error">{subtitleListError}</p>
              ) : (
                <>
                  <TvWatchOption
                    code="CC"
                    title="Off"
                    detail="Hide subtitles"
                    selected={activeSubtitle === null}
                    onClick={() => {
                      selectSubtitleOnNative(null);
                      closeMenus();
                      revealControls(false);
                    }}
                  />
                  {subtitles.map((sub) => (
                    <TvSubtitleTrackRow
                      key={sub.id}
                      code={subtitleTrackCode(sub)}
                      title={subtitleTrackTitle(sub)}
                      detail={subtitleTrackDetail(sub)}
                      selected={activeSubtitle === sub.id}
                      removable={isOnlineSubtitleSource(sub.source)}
                      onSelect={() => {
                        selectSubtitleOnNative(sub.id);
                        closeMenus();
                        revealControls(false);
                      }}
                      onRemove={() => {
                        void removeSubtitleTrack(sub.id);
                      }}
                    />
                  ))}
                  {subtitles.length === 0 ? (
                    <p className="tv-watch-drawer-note">No subtitle files available.</p>
                  ) : null}
                  {subtitleSync.enabled ? (
                    activeSubtitleTrack?.kind === "bitmap" ? (
                      <p className="tv-watch-drawer-note">
                        Bitmap subtitles are timed by the stream and cannot be shifted here.
                      </p>
                    ) : (
                      <SubtitleSyncControls
                        tv
                        enabled
                        offsetSeconds={subtitleSync.offsetSeconds}
                        onAdjust={subtitleSync.adjust}
                        onReset={subtitleSync.reset}
                      />
                    )
                  ) : null}
                </>
              )}
            </TvWatchMenuList>
          )}
        </TvWatchDrawer>
      )}

      {qualityMenuOpen && (
        <TvWatchDrawer
          title="Quality"
          description="Video stream"
          currentLabel={qualityLabel(quality, sourceHeight, sourceWidth)}
          onDismiss={closeMenus}
        >
          <TvWatchMenuList className="tv-watch-drawer-list">
            {availableQualities.map((option) => {
              const code = option === "original"
                ? "SRC"
                : option === "2160p"
                  ? "4K"
                  : option === "1080p"
                    ? "FHD"
                    : option === "720p"
                      ? "HD"
                      : "SD";
              return (
                <TvWatchOption
                  key={option}
                  code={code}
                  title={qualityLabel(option, sourceHeight, sourceWidth)}
                  detail={option === "original" ? "Source file" : "Transcode"}
                  selected={quality === option}
                  disabled={option !== "original" && !transcodingEnabled}
                  onClick={() => {
                    if (option === quality) {
                      closeMenus();
                      revealControls(false);
                    } else {
                      changeQuality(option);
                    }
                  }}
                />
              );
            })}
          </TvWatchMenuList>
        </TvWatchDrawer>
      )}

      {chapterMenuOpen && canOpenChapters && (
        <WatchChaptersPanel
          tv
          chapters={chapters}
          activeIndex={currentChapterIndex}
          onClose={closeMenus}
          onSelect={(chapter) => {
            discardScrubPreview();
            seekToAbsolute(chapter.startMs / 1000);
            closeMenus();
          }}
          lookupCue={lookupCue}
          spriteUrl={thumbnails?.spriteUrl ?? null}
        />
      )}

      <SubtitleSearchDialog
        tv
        open={subtitleSearchOpen}
        defaultLanguage={profileDefaultLanguage}
        onClose={() => setSubtitleSearchOpen(false)}
        fileId={fileId}
        type={type}
        opensubtitlesConfigured={opensubtitlesConfigured}
        wyzieConfigured={wyzieConfigured}
        onDownloaded={(track) => {
          selectSubtitleOnNative(track.id, track);
          void refreshSubtitles(track);
        }}
      />
    </div>
  );
}
