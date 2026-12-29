"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, type UserProfile } from "@/lib/api";
import { raiseNativeWebOverlay, stopNativePlayback } from "@/lib/android-bridge";
import { invalidateApiCache } from "@/lib/api-cache";
import { preloadProfileAvatar } from "@/lib/profile-avatar-cache";
import { announceProfileSwitched } from "@/lib/profile-events";

type ProfileContextValue = {
  profiles: UserProfile[];
  currentProfile: UserProfile | null;
  selected: boolean;
  loading: boolean;
  error: string | null;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  upsertProfile: (profile: UserProfile) => void;
  removeProfile: (profileId: number) => void;
  switchProfile: (profileId: number, pin?: string) => Promise<void>;
};

const ProfileContext = createContext<ProfileContextValue | null>(null);

function stopPlaybackForProfileSwitch(): void {
  if (typeof document !== "undefined") {
    document.documentElement.removeAttribute("data-native-video");
    for (const video of document.querySelectorAll("video")) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
  }
  raiseNativeWebOverlay();
  stopNativePlayback();
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [currentProfileId, setCurrentProfileId] = useState<number | null>(null);
  const [selected, setSelected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refreshRequest = useRef(0);

  const refresh = useCallback(async (options?: { silent?: boolean }) => {
    const request = ++refreshRequest.current;
    if (!options?.silent) setLoading(true);
    try {
      const data = await api.getProfiles();
      if (request !== refreshRequest.current) return;
      await Promise.all(data.profiles.map((profile) => preloadProfileAvatar(profile.avatarPath)));
      if (request !== refreshRequest.current) return;
      setProfiles(data.profiles);
      setCurrentProfileId(data.currentProfileId);
      setSelected(data.selected);
      setError(null);
    } catch (err) {
      if (request !== refreshRequest.current) return;
      const message = err instanceof Error ? err.message : "Could not load profiles";
      setError(message);
      if (!options?.silent) setProfiles([]);
    } finally {
      if (request === refreshRequest.current && !options?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const upsertProfile = useCallback((profile: UserProfile) => {
    refreshRequest.current += 1;
    void preloadProfileAvatar(profile.avatarPath);
    setProfiles((current) => {
      const index = current.findIndex((entry) => entry.id === profile.id);
      if (index === -1) return [...current, profile].sort((left, right) => left.id - right.id);
      return current.map((entry) => entry.id === profile.id ? profile : entry);
    });
    setCurrentProfileId((current) => current ?? profile.id);
    setSelected(true);
    setError(null);
  }, []);

  const removeProfile = useCallback((profileId: number) => {
    refreshRequest.current += 1;
    setProfiles((current) => current.filter((profile) => profile.id !== profileId));
    setCurrentProfileId((current) => current === profileId ? null : current);
  }, []);

  const switchProfile = useCallback(async (profileId: number, pin?: string) => {
    const result = await api.switchProfile(profileId, pin);
    await preloadProfileAvatar(result.profile.avatarPath);
    refreshRequest.current += 1;
    invalidateApiCache();
    stopPlaybackForProfileSwitch();
    setProfiles((current) => {
      const index = current.findIndex((profile) => profile.id === result.profile.id);
      if (index === -1) return current;
      const next = [...current];
      next[index] = { ...next[index], ...result.profile };
      return next;
    });
    setCurrentProfileId(result.profile.id);
    setSelected(true);
    setError(null);
    announceProfileSwitched(result.profile.id);
  }, []);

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
      upsertProfile,
      removeProfile,
      switchProfile,
    }),
    [
      profiles,
      currentProfile,
      selected,
      loading,
      error,
      refresh,
      upsertProfile,
      removeProfile,
      switchProfile,
    ],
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
