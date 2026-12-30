import type { SubtitleStyles } from "@/lib/subtitle-styles";
import { withBasePath } from "@/lib/base-path";
import {
  resolveNativeSubtitleApplyMode,
  resolveNativeSubtitleTransport,
  shouldRebuildNativePlaybackForSubtitleChange,
} from "@/lib/native-subtitle-hot-swap";

export interface NativePlaybackRequest {
  url: string;
  title: string;
  posterUrl?: string;
  fileId: number;
  /** Active MEDIA! profile; sent with the native media cookie. */
  profileId?: number;
  itemType: "movie" | "episode";
  startSeconds: number;
  durationMs: number;
  isHls: boolean;
  subtitleUrl?: string;
  /** Server-reported HDR metadata — native player passes HDR through to the panel. */
  isHdr?: boolean;
  /** Source carries a Dolby Vision layer — keep DV output engaged natively. */
  dolbyVision?: boolean;
  /** Keep the current native player running until this request can take over. */
  handoff?: boolean;
  /** Coded frame height when known — TV uses a mid-band ExoPlayer buffer for UHD. */
  sourceHeight?: number;
  /** Coded frame width when known. */
  sourceWidth?: number;
  /** Fallback for containers where Media3 doesn't expose a frame rate. */
  sourceFps?: number;
  /** Zero-based audio stream ordinal selected in the server probe. */
  audioTrackIndex?: number;
  /** Zero-based embedded bitmap subtitle ordinal rendered directly by Media3. */
  embeddedSubtitleIndex?: number;
}

export interface NativePlaybackState {
  currentTime: number;
  duration: number;
  /** Highest buffered position in seconds (player timeline). */
  buffered: number;
  bufferedRanges?: Array<{ start: number; end: number }>;
  isPlaying: boolean;
  isBuffering: boolean;
  /** The native 4K player is still receiving playable samples during a refill. */
  isBufferingProgressing?: boolean;
  /**
   * Sticky: true after ExoPlayer has reached READY at least once this session.
   * Combined with isBuffering this means mid-playback rebuffer (not cold start).
   */
  ready: boolean;
  /** Bumps when ExoPlayer actually presents this session (after a quality handoff swap). */
  playbackEpoch?: number;
}

export interface NativePlaybackEndedState {
  /** Native player generation that reached the end. */
  playbackEpoch?: number;
}

export type NativeVideoDisplayMode = "fit" | "fill" | "stretch";

type AndroidBridge = NonNullable<Window["MediaAndroid"]>;

interface NativePlayerBridge {
  onState?: (state: NativePlaybackState) => void;
  onError?: () => void;
  onEnded?: (state?: NativePlaybackEndedState) => void;
}

function getAndroidBridge(): AndroidBridge | undefined {
  if (typeof window === "undefined") return undefined;
  return window.MediaAndroid;
}

export function nativeTvPlayerAvailable(): boolean {
  return typeof getAndroidBridge()?.play === "function";
}

export function androidTvShellSupportsLogout(): boolean {
  return typeof getAndroidBridge()?.logout === "function";
}

export function getAndroidTvAccountAction(): (() => void) | undefined {
  const bridge = getAndroidBridge();
  if (typeof bridge?.openAccountMenu === "function") return () => bridge.openAccountMenu?.();
}

export function setAndroidWebVideoPlaying(playing: boolean): void {
  getAndroidBridge()?.setWebVideoPlaying?.(playing);
}

export function hasAndroidUhdDisplay(): boolean {
  return getAndroidBridge()?.hasUhdDisplay?.() === true;
}

export function setAndroidSearchKeyboardVisible(visible: boolean): void {
  getAndroidBridge()?.setSearchKeyboardVisible?.(visible);
}

/**
 * True when the native device's HEVC decoder delivers frames unevenly (visible
 * stutter on direct HEVC playback). Such devices should transcode HEVC to H.264.
 * Defaults to false when the bridge is absent or the method is missing (older
 * APKs) so behavior is unchanged — no device transcodes unless it opts in.
 */
export function hasJudderyHevcDecoder(): boolean {
  const bridge = getAndroidBridge();
  if (typeof bridge?.hevcDirectPlayReliable !== "function") return false;
  try {
    return bridge.hevcDirectPlayReliable() === false;
  } catch {
    return false;
  }
}

export function toAbsoluteMediaUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  const prefixed = withBasePath(path.startsWith("/") ? path : `/${path}`);
  if (typeof window === "undefined") return prefixed;
  return new URL(prefixed, window.location.origin).toString();
}

export function prepareNativeVideoOverlay(): void {
  getAndroidBridge()?.prepareNativeVideo?.();
}

export function startNativePlayback(request: NativePlaybackRequest): void {
  getAndroidBridge()?.play?.(JSON.stringify(request));
}

export function pauseNativePlayback(): void {
  getAndroidBridge()?.pause?.();
}

export function resumeNativePlayback(): void {
  getAndroidBridge()?.resume?.();
}

export function seekNativePlayback(positionMs: number): void {
  getAndroidBridge()?.seekTo?.(positionMs);
}

/** Switch audio inside a direct-play native session without rebuilding the stream. */
export function selectNativeAudioTrack(index: number): boolean {
  const bridge = getAndroidBridge();
  if (typeof bridge?.setAudioTrack !== "function" || index < 0) return false;
  try {
    return bridge.setAudioTrack(index) === true;
  } catch {
    return false;
  }
}

export function stopNativePlayback(): void {
  getAndroidBridge()?.stop?.();
}

/** Newer Android TV builds decode embedded PGS/VobSub cues directly in ExoPlayer. */
export function supportsNativeEmbeddedBitmapSubtitles(): boolean {
  return typeof getAndroidBridge()?.setEmbeddedSubtitle === "function";
}

/** Select a zero-based embedded bitmap track, or -1 to turn subtitles off. */
export function selectNativeEmbeddedSubtitle(index: number): boolean {
  const bridge = getAndroidBridge();
  if (typeof bridge?.setEmbeddedSubtitle !== "function") return false;
  try {
    return bridge.setEmbeddedSubtitle(index) === true;
  } catch {
    return false;
  }
}

/** Swap subtitle track without tearing down native playback. Returns false if unsupported. */
export function updateNativeSubtitles(subtitleUrl?: string): boolean {
  const bridge = getAndroidBridge();
  if (typeof bridge?.setSubtitles !== "function") return false;
  return bridge.setSubtitles(subtitleUrl ?? "") === true;
}

/** Apply already-fetched VTT to the native overlay. Instant when the cache is warm. */
function updateNativeSubtitleVtt(vtt: string): boolean {
  const bridge = getAndroidBridge();
  if (typeof bridge?.setSubtitleVtt !== "function") return false;
  try {
    return bridge.setSubtitleVtt(vtt) === true;
  } catch {
    return false;
  }
}

/** Caption change for the current native session — overlay only, never rebuilds video. */
export function applyNativeSubtitleTrack(options: {
  subtitleUrl?: string;
  vtt?: string | null;
}): boolean {
  const bridge = getAndroidBridge();
  if (!bridge) return false;
  const mode = resolveNativeSubtitleApplyMode(bridge);
  if (shouldRebuildNativePlaybackForSubtitleChange(mode)) return false;

  const transport = resolveNativeSubtitleTransport(options);
  if (transport === "off") {
    return updateNativeSubtitles(undefined);
  }
  if (transport === "vtt" && options.vtt && updateNativeSubtitleVtt(options.vtt)) {
    return true;
  }
  if (options.subtitleUrl) {
    return updateNativeSubtitles(options.subtitleUrl);
  }
  return false;
}

export function setNativeVideoDisplayMode(mode: NativeVideoDisplayMode): void {
  getAndroidBridge()?.setVideoDisplayMode?.(mode);
}

/** Re-sync play/pause UI after the WebView resumes from background. */
export function syncNativePlaybackState(): void {
  getAndroidBridge()?.syncPlaybackState?.();
}

let lastNativeWebOverlayAlpha: number | null = null;

/** Hide the WebView layer during native playback so it does not dim ExoPlayer below. */
export function setNativeWebOverlayAlpha(alpha: number, force = false): void {
  const clamped = alpha <= 0 ? 0 : alpha >= 1 ? 1 : alpha;
  if (!force && lastNativeWebOverlayAlpha === clamped) return;
  lastNativeWebOverlayAlpha = clamped;
  getAndroidBridge()?.setWebOverlayAlpha?.(clamped);
}

/**
 * Put the WebView in front of ExoPlayer so HTML chrome can paint.
 *
 * Older APKs skip setWebOverlayAlpha(1) when the last value was already 1,
 * leaving the player view in front after the previous title hid chrome.
 * Pulse 0→1 on those builds so z-order is re-applied.
 */
export function raiseNativeWebOverlay(): void {
  const bridge = getAndroidBridge();
  if (typeof bridge?.raiseWebOverlay === "function") {
    lastNativeWebOverlayAlpha = 1;
    bridge.raiseWebOverlay();
    return;
  }
  if (lastNativeWebOverlayAlpha === 1) {
    setNativeWebOverlayAlpha(0, true);
  }
  setNativeWebOverlayAlpha(1, true);
}

/** Native TV startup splash — dismiss once web UI is painted. */
export function notifyAndroidTvBootReady(): void {
  getAndroidBridge()?.notifyTvBootReady?.();
}

/** Apply user subtitle appearance settings to ExoPlayer's SubtitleView. */
export function setNativeSubtitleStyles(styles: SubtitleStyles): void {
  const bridge = getAndroidBridge();
  if (typeof bridge?.setSubtitleStyles !== "function") return;
  bridge.setSubtitleStyles(JSON.stringify(styles));
}

export function nativeSubtitleStylesAvailable(): boolean {
  return typeof getAndroidBridge()?.setSubtitleStyles === "function";
}

export function registerNativePlayerHandlers(handlers: {
  onState?: (state: NativePlaybackState) => void;
  onError?: () => void;
  onEnded?: (state?: NativePlaybackEndedState) => void;
}): () => void {
  const bridge: NativePlayerBridge = {
    onState: (state: NativePlaybackState) => handlers.onState?.(state),
    onError: () => handlers.onError?.(),
    onEnded: (state) => handlers.onEnded?.(state),
  };

  window.__mediaNativePlayer = bridge;

  return () => {
    delete window.__mediaNativePlayer;
  };
}

/** TV shell calls this before default WebView/history back navigation. */
export function registerWatchBackHandler(handler: (() => boolean) | undefined): () => void {
  if (typeof window === "undefined") return () => {};
  window.__mediaWatchHandleBack = handler;
  return () => {
    delete window.__mediaWatchHandleBack;
  };
}

export function notifyAndroidLogout() {
  if (typeof window === "undefined") return;
  getAndroidBridge()?.logout();
}

declare global {
  interface Window {
    MediaAndroid?: {
      logout: () => void;
      openAccountMenu?: () => void;
      setWebVideoPlaying?: (playing: boolean) => void;
      hasUhdDisplay?: () => boolean;
      hevcDirectPlayReliable?: () => boolean;
      prepareNativeVideo?: () => void;
      play: (payload: string) => void;
      pause: () => void;
      resume: () => void;
      seekTo: (positionMs: number) => void;
      setAudioTrack?: (index: number) => boolean;
      setEmbeddedSubtitle?: (index: number) => boolean;
      stop: () => void;
      setSubtitles?: (subtitleUrl: string) => boolean;
      setSubtitleVtt?: (vtt: string) => boolean;
      setSubtitleStyles?: (json: string) => boolean;
      setVideoDisplayMode?: (mode: NativeVideoDisplayMode) => void;
      syncPlaybackState?: () => void;
      setWebOverlayAlpha?: (alpha: number) => void;
      raiseWebOverlay?: () => void;
      notifyTvBootReady?: () => void;
      setSearchKeyboardVisible?: (visible: boolean) => void;
    };
    __mediaNativePlayer?: NativePlayerBridge;
    /** Watch view back handler for Android TV remote. Return true when consumed. */
    __mediaWatchHandleBack?: () => boolean;
    __mediaSearchHandleBack?: () => boolean;
    /** Catalog + watch Back — consumes in JS so native goBack is not a second hop. */
    __mediaHandleBack?: () => boolean;
    __mediaNavigate?: (url: string) => boolean;
  }
}

export {};
