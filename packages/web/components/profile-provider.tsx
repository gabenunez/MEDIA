"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api, type UserProfile } from "@/lib/api";

type ProfileContextValue = {
  profiles: UserProfile[];
  currentProfile: UserProfile | null;
  selected: boolean;
  loading: boolean;
  error: string | null;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  switchProfile: (profileId: number, pin?: string) => Promise<void>;
};

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [currentProfileId, setCurrentProfileId] = useState<number | null>(null);
  const [selected, setSelected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) setLoading(true);
    try {
      const data = await api.getProfiles();
      setProfiles(data.profiles);
      setCurrentProfileId(data.currentProfileId);
      setSelected(data.selected);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load profiles";
      setError(message);
      if (!options?.silent) setProfiles([]);
    } finally {
      if (!options?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const switchProfile = useCallback(async (profileId: number, pin?: string) => {
    await api.switchProfile(profileId, pin);
    await refresh({ silent: true });
  }, [refresh]);

  const currentProfile = useMemo(
    () =>
      profiles.find((profile) => profile.id === currentProfileId) ??
      profiles[0] ??
      null,
    [profiles, currentProfileId],
  );

  const value = useMemo<ProfileContextValue>(
    () => ({
      profiles,
      currentProfile,
      selected,
      loading,
      error,
      refresh,
      switchProfile,
    }),
    [profiles, currentProfile, selected, loading, error, refresh, switchProfile],
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfiles(): ProfileContextValue {
  const context = useContext(ProfileContext);
  if (!context) {
    throw new Error("useProfiles must be used within ProfileProvider");
  }
  return context;
}

export function useOptionalProfiles(): ProfileContextValue | null {
  return useContext(ProfileContext);
}
