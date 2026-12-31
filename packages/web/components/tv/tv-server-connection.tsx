"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Loader2, RefreshCw, Settings, WifiOff } from "lucide-react";
import { api } from "@/lib/api";
import {
  getAndroidTvAccountAction,
  raiseNativeWebOverlay,
} from "@/lib/android-bridge";
import {
  getServerConnectionSnapshot,
  nextServerRetryDelayMs,
  reportServerUnreachable,
  SERVER_RECONNECTED_EVENT,
  shouldShowServerOutage,
  shouldReloadAfterReconnect,
  subscribeServerConnection,
  type ServerConnectionSnapshot,
} from "@/lib/server-connection";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { focusPrimaryContentItem, focusTvItem, getLastTvFocus } from "@/lib/tv-focus";
import { useTvMode } from "@/lib/tv-mode";
import { TvFocusButton } from "@/components/tv/tv-focus-link";

type ServerConnectionContextValue = {
  snapshot: ServerConnectionSnapshot;
  checking: boolean;
  retryNow: () => Promise<void>;
};

const ServerConnectionContext = createContext<ServerConnectionContextValue>({
  snapshot: getServerConnectionSnapshot(),
  checking: false,
  retryNow: async () => {},
});

export function useServerConnectionState() {
  return useContext(ServerConnectionContext);
}

export function ServerConnectionProvider({ children }: { children: ReactNode }) {
  const isTv = useTvMode();
  const snapshot = useSyncExternalStore(
    subscribeServerConnection,
    getServerConnectionSnapshot,
    getServerConnectionSnapshot,
  );
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);
  const previousStatusRef = useRef(snapshot.status);

  const probe = useCallback(async () => {
    if (checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    try {
      await api.getAuthStatus();
    } catch {
      // fetchApi records reachability; this probe only needs to wake the server.
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!isTv) return;
    const onOffline = () => reportServerUnreachable("browser-offline");
    const onOnline = () => {
      if (getServerConnectionSnapshot().status === "unreachable") void probe();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [isTv, probe]);

  useEffect(() => {
    if (!isTv || snapshot.status !== "unreachable") return;
    let cancelled = false;
    let timer: number | null = null;
    let attempt = 0;
    const schedule = () => {
      timer = window.setTimeout(async () => {
        if (cancelled) return;
        await probe();
        if (cancelled) return;
        attempt += 1;
        schedule();
      }, nextServerRetryDelayMs(attempt));
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [isTv, probe, snapshot.status]);

  useEffect(() => {
    const previous = previousStatusRef.current;
    previousStatusRef.current = snapshot.status;
    if (previous !== "unreachable" || snapshot.status !== "online") return;
    window.dispatchEvent(new Event(SERVER_RECONNECTED_EVENT));
    if (shouldReloadAfterReconnect(window.location.pathname)) {
      window.location.reload();
    }
  }, [snapshot.recoveryCount, snapshot.status]);

  return (
    <ServerConnectionContext.Provider
      value={{ snapshot, checking, retryNow: probe }}
    >
      {children}
    </ServerConnectionContext.Provider>
  );
}

function activeConnectionOverlayItem(overlay: HTMLElement): HTMLElement | null {
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    overlay.contains(active) &&
    active.hasAttribute("data-tv-item")
  ) {
    return active;
  }
  return (
    overlay.querySelector<HTMLElement>("[data-tv-item][data-tv-focused]") ??
    overlay.querySelector<HTMLElement>("[data-tv-connection-primary]") ??
    overlay.querySelector<HTMLElement>("[data-tv-item]")
  );
}

function nextConnectionOverlayItem(
  overlay: HTMLElement,
  current: HTMLElement,
  direction: "left" | "right" | "up" | "down",
): HTMLElement {
  const items = Array.from(overlay.querySelectorAll<HTMLElement>("[data-tv-item]"))
    .filter((item) => item.tabIndex >= 0 && item.getBoundingClientRect().width > 0);
  const rect = current.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const item of items) {
    if (item === current) continue;
    const other = item.getBoundingClientRect();
    const ox = other.left + other.width / 2;
    const oy = other.top + other.height / 2;
    if (direction === "left" && ox >= cx - 4) continue;
    if (direction === "right" && ox <= cx + 4) continue;
    if (direction === "up" && oy >= cy - 4) continue;
    if (direction === "down" && oy <= cy + 4) continue;
    const horizontal = direction === "left" || direction === "right";
    const primary = horizontal ? Math.abs(ox - cx) : Math.abs(oy - cy);
    const secondary = horizontal ? Math.abs(oy - cy) : Math.abs(ox - cx);
    const score = primary + secondary * 3;
    if (score < bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best ?? current;
}

export function TvServerUnreachableOverlay() {
  const isTv = useTvMode();
  const { snapshot, checking, retryNow } = useServerConnectionState();
  const visible = isTv && shouldShowServerOutage(snapshot);
  const retryRef = useRef<HTMLButtonElement>(null);
  const [openAccountMenu, setOpenAccountMenu] = useState<(() => void) | undefined>();

  useEffect(() => {
    if (!visible) return;
    const previousFocus = getLastTvFocus();
    markTvBootContentReady();
    raiseNativeWebOverlay();
    setOpenAccountMenu(() => getAndroidTvAccountAction());
    const previousBackHandler = window.__mediaHandleBack;
    const blockBack = () => true;
    window.__mediaHandleBack = blockBack;
    const frame = window.requestAnimationFrame(() => {
      if (retryRef.current) focusTvItem(retryRef.current);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (window.__mediaHandleBack === blockBack) {
        window.__mediaHandleBack = previousBackHandler;
      }
      // Removing the focused overlay button sends focus to body. Restore the
      // last catalog control (or the page's first action) after reconnect.
      window.requestAnimationFrame(() => {
        if (document.querySelector("[data-tv-connection-overlay]")) return;
        const restore =
          previousFocus?.isConnected &&
          !previousFocus.closest("[data-tv-connection-overlay]") &&
          previousFocus.closest("main") &&
          !previousFocus.closest("[inert]")
            ? previousFocus
            : null;
        if (restore) {
          focusTvItem(restore);
        } else {
          focusPrimaryContentItem();
        }
      });
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const isEnter =
        event.key === "Enter" || event.key === "NumpadEnter" || event.key === "Select";
      const direction =
        event.key === "ArrowLeft" ? "left" :
        event.key === "ArrowRight" ? "right" :
        event.key === "ArrowUp" ? "up" :
        event.key === "ArrowDown" ? "down" : null;
      if (!isEnter && !direction) return;
      const overlay = document.querySelector<HTMLElement>("[data-tv-connection-overlay]");
      const active = overlay ? activeConnectionOverlayItem(overlay) : null;
      if (!overlay || !active) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (isEnter) {
        if (active.tagName === "BUTTON" || active.tagName === "A") active.click();
        return;
      }
      if (!direction) return;
      focusTvItem(nextConnectionOverlayItem(overlay, active, direction));
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      data-tv-connection-overlay=""
      className="tv-connection-overlay tv-ui"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="tv-connection-title"
      aria-describedby="tv-connection-description"
    >
      <div className="tv-connection-card">
        <span className="tv-connection-icon" aria-hidden="true">
          <WifiOff />
        </span>
        <p className="tv-connection-kicker">Connection interrupted</p>
        <h1 id="tv-connection-title">Can’t reach MEDIA!</h1>
        <p id="tv-connection-description" className="tv-connection-copy">
          The server may be restarting or temporarily offline. Check that it is
          running and this TV is on the same network.
        </p>
        <div
          className="tv-connection-actions"
          data-tv-row=""
          data-tv-wrap-nav=""
        >
          <TvFocusButton
            ref={retryRef}
            data-tv-connection-primary=""
            aria-disabled={checking || undefined}
            className="tv-connection-retry"
            onClick={() => {
              if (!checking) void retryNow();
            }}
          >
            {checking ? (
              <Loader2 className="motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            <span>{checking ? "Trying again…" : "Try again"}</span>
          </TvFocusButton>
          {openAccountMenu ? (
            <TvFocusButton
              variant="card"
              className="tv-connection-server"
              onClick={openAccountMenu}
            >
              <Settings aria-hidden="true" />
              <span>Server settings</span>
            </TvFocusButton>
          ) : null}
        </div>
        <p className="tv-connection-status" role="status">
          {checking
            ? "Checking the server connection…"
            : "We’ll reconnect automatically when MEDIA! is available."}
        </p>
      </div>
    </div>
  );
}
