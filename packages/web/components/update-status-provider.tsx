"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, type UpdateStatus } from "@/lib/api";
import { reloadForFreshAssets } from "@/lib/stale-chunk-recovery";

const UPDATE_POLL_MS = 15 * 60 * 1000;
const UPDATE_IN_PROGRESS_POLL_MS = 2000;

type UpdateStatusContextValue = {
  status: UpdateStatus | null;
  loading: boolean;
  checking: boolean;
  refresh: (force?: boolean) => Promise<UpdateStatus | null>;
  setIncludeBetaReleases: (include: boolean) => void;
  dismissUpdateError: () => Promise<boolean>;
  modalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
};

const UpdateStatusContext = createContext<UpdateStatusContextValue | null>(null);

export function UpdateStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const wasUpdatingRef = useRef(false);
  const cancelledRef = useRef(false);
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runPollRef = useRef<() => Promise<void>>(async () => {});
  const preferenceVersionRef = useRef(0);

  const schedulePoll = useCallback((delayMs: number) => {
    if (pollTimeoutRef.current) {
      clearTimeout(pollTimeoutRef.current);
    }
    pollTimeoutRef.current = setTimeout(() => {
      void runPollRef.current();
    }, delayMs);
  }, []);

  const refresh = useCallback(
    async (
      force = false,
      options: { reschedule?: boolean } = {},
    ): Promise<UpdateStatus | null> => {
      const { reschedule = true } = options;
      const preferenceVersion = preferenceVersionRef.current;
      if (force) setChecking(true);

      try {
        const next = await api.checkForUpdates(force);
        // A check started before the beta preference changed carries the old
        // release channel. Discard it instead of snapping the checkbox back.
        if (preferenceVersion !== preferenceVersionRef.current) return null;
        setStatus(next);

        if (next?.updateInProgress) {
          wasUpdatingRef.current = true;
          setModalOpen(true);
          if (reschedule) {
            schedulePoll(0);
          }
        }

        return next;
      } catch {
        return null;
      } finally {
        setLoading(false);
        setChecking(false);
      }
    },
    [schedulePoll],
  );

  runPollRef.current = async () => {
    if (cancelledRef.current) return;

    if (wasUpdatingRef.current) {
      try {
        const progressRes = await api.getUpdateProgress();
        const stillUpdating = progressRes.updateInProgress;

        setStatus((prev) =>
          prev
            ? {
                ...prev,
                updateInProgress: stillUpdating,
                updateProgress: progressRes.progress,
              }
            : prev,
        );

        if (wasUpdatingRef.current && !stillUpdating) {
          wasUpdatingRef.current = false;
          if (progressRes.progress?.phase === "failed") {
            schedulePoll(UPDATE_POLL_MS);
            return;
          }
          await refresh(true, { reschedule: false });
          reloadForFreshAssets("server-update-complete");
          return;
        } else {
          wasUpdatingRef.current = stillUpdating;
        }
      } catch {
        // Keep polling through transient errors until the update reports completion.
      }

      if (!cancelledRef.current) {
        schedulePoll(
          wasUpdatingRef.current ? UPDATE_IN_PROGRESS_POLL_MS : UPDATE_POLL_MS,
        );
      }
      return;
    }

    const next = await refresh(false, { reschedule: false });
    if (cancelledRef.current) return;

    wasUpdatingRef.current = Boolean(next?.updateInProgress);
    if (next?.updateInProgress) {
      setModalOpen(true);
    }

    schedulePoll(
      wasUpdatingRef.current ? UPDATE_IN_PROGRESS_POLL_MS : UPDATE_POLL_MS,
    );
  };

  useEffect(() => {
    cancelledRef.current = false;

    void refresh(false, { reschedule: false }).then((next) => {
      if (cancelledRef.current) return;
      wasUpdatingRef.current = Boolean(next?.updateInProgress);
      schedulePoll(wasUpdatingRef.current ? 0 : UPDATE_POLL_MS);
    });

    return () => {
      cancelledRef.current = true;
      if (pollTimeoutRef.current) {
        clearTimeout(pollTimeoutRef.current);
      }
    };
  }, [refresh, schedulePoll]);

  const setIncludeBetaReleases = useCallback((include: boolean) => {
    preferenceVersionRef.current += 1;
    setStatus((previous) =>
      previous ? { ...previous, includeBetaReleases: include } : previous,
    );
  }, []);
  const dismissUpdateError = useCallback(async () => {
    const result = await api.dismissUpdateFailure();
    if (result.dismissed) {
      setStatus((previous) =>
        previous ? { ...previous, updateProgress: null } : previous,
      );
      await refresh(true, { reschedule: false });
    }
    return result.dismissed;
  }, [refresh]);
  const openModal = useCallback(() => setModalOpen(true), []);
  const closeModal = useCallback(() => setModalOpen(false), []);

  return (
    <UpdateStatusContext.Provider
      value={{
        status,
        loading,
        checking,
        refresh,
        setIncludeBetaReleases,
        dismissUpdateError,
        modalOpen,
        openModal,
        closeModal,
      }}
    >
      {children}
    </UpdateStatusContext.Provider>
  );
}

export function useUpdateStatus() {
  const context = useContext(UpdateStatusContext);
  if (!context) {
    throw new Error("useUpdateStatus must be used within UpdateStatusProvider");
  }
  return context;
}
