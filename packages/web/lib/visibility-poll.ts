export type VisibilityPollDelay = number | null;

export interface VisibilityAwarePollingOptions<T> {
  poll: () => Promise<T>;
  nextDelayMs: (value: T | null, failed: boolean) => VisibilityPollDelay;
  immediate?: boolean;
  onError?: (error: unknown) => void;
}

function documentHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

/**
 * Run a non-overlapping poll that pauses while the page is hidden.
 *
 * Each request schedules the next one only after it settles. Returning null
 * from nextDelayMs stops the loop until visibility changes again.
 */
export function startVisibilityAwarePolling<T>({
  poll,
  nextDelayMs,
  immediate = true,
  onError,
}: VisibilityAwarePollingOptions<T>): () => void {
  let stopped = false;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer != null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = (value: T | null, failed: boolean) => {
    if (stopped || running || documentHidden()) return;
    const delay = nextDelayMs(value, failed);
    if (delay == null) return;
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      void run();
    }, Math.max(0, delay));
  };

  const run = async () => {
    if (stopped || running || documentHidden()) return;
    clearTimer();
    running = true;
    let value: T | null = null;
    let failed = false;
    try {
      value = await poll();
    } catch (error) {
      failed = true;
      onError?.(error);
    } finally {
      running = false;
      if (!stopped) schedule(value, failed);
    }
  };

  const onVisibility = () => {
    if (documentHidden()) {
      clearTimer();
      return;
    }
    if (!running) {
      clearTimer();
      void run();
    }
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  if (immediate && !documentHidden()) void run();
  else schedule(null, false);

  return () => {
    stopped = true;
    clearTimer();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
  };
}
