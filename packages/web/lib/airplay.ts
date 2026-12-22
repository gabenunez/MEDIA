export interface AirPlayVideoElement extends HTMLVideoElement {
  webkitShowPlaybackTargetPicker?: () => void;
  readonly webkitCurrentPlaybackTargetIsWireless?: boolean;
}

function asAirPlayVideo(video: unknown): AirPlayVideoElement | null {
  return video && typeof video === "object"
    ? (video as AirPlayVideoElement)
    : null;
}

/** Safari/WebKit exposes this method only when AirPlay route picking is supported. */
export function isAirPlaySupported(video: unknown): video is AirPlayVideoElement {
  return typeof asAirPlayVideo(video)?.webkitShowPlaybackTargetPicker === "function";
}

export function isAirPlayActive(video: unknown): boolean {
  const candidate = asAirPlayVideo(video);
  return isAirPlaySupported(candidate) &&
    candidate.webkitCurrentPlaybackTargetIsWireless === true;
}

/** Must be called synchronously from the button's click handler (user gesture). */
export function showAirPlayPicker(video: unknown): boolean {
  const candidate = asAirPlayVideo(video);
  if (!isAirPlaySupported(candidate)) return false;
  candidate.webkitShowPlaybackTargetPicker?.();
  return true;
}
