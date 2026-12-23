"use client";

import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { useUpdateStatus } from "@/components/update-status-provider";

function updateErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message === "Failed to fetch") {
    return "Could not reach the server. If an update is already running, wait for it to finish and refresh this page.";
  }
  if (error instanceof Error) return error.message;
  return "Update failed to start";
}

export function useApplyUpdate() {
  const { status, refresh } = useUpdateStatus();
  const [applying, setApplying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applyUpdate = useCallback(async () => {
    if (!status?.latestVersion) return;
    setApplying(true);
    setError(null);
    setMessage(null);
    try {
      const result = await api.applyUpdate(`v${status.latestVersion}`);
      setMessage(result.message);
      await refresh(true);
    } catch (err) {
      setError(updateErrorMessage(err));
    } finally {
      setApplying(false);
    }
  }, [refresh, status?.latestVersion]);

  return { applying, message, error, applyUpdate };
}
