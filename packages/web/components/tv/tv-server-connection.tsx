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
  shouldReloadAfterReconnect,
  subscribeServerConnection,
  type ServerConnectionSnapshot,
} from "@/lib/server-connection";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import { focusTvItem } from "@/lib/tv-focus";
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

export function TvServerUnreachableOverlay() {
  const isTv = useTvMode();
  const { snapshot, checking, retryNow } = useServerConnectionState();
  const visible = isTv && snapshot.status === "unreachable";
  const retryRef = useRef<HTMLButtonElement>(null);
  const [openAccountMenu, setOpenAccountMenu] = useState<(() => void) | undefined>();

  useEffect(() => {
    if (!visible) return;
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
    };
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
