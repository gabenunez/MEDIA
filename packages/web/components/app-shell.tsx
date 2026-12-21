"use client";

import { Fragment, useEffect, type ReactNode } from "react";
import { AuthProvider } from "@/components/auth-gate";
import { ProfileProvider, useProfiles } from "@/components/profile-provider";
import { ProfileChooser } from "@/components/profile-chooser";
import { AudioUnlock } from "@/components/audio-unlock";
import { PwaRegister } from "@/components/pwa-register";
import { PwaInstallBanner } from "@/components/pwa-install-banner";
import { ThemeMusicSettingsProvider } from "@/components/theme-music-settings";
import { SubtitleStylesProvider } from "@/components/subtitle-style-settings";
import { ScanStatusProvider } from "@/components/scan-status-provider";
import { UpdateStatusProvider } from "@/components/update-status-provider";
import { UpdateModal } from "@/components/update-modal";
import { Navbar } from "@/components/navbar";
import { TvShell } from "@/components/tv/tv-shell";
import { TvBootReadyProvider } from "@/components/tv/tv-boot-ready";
import {
  ServerConnectionProvider,
  TvServerUnreachableOverlay,
} from "@/components/tv/tv-server-connection";
import { TvModeProvider, useTvMode } from "@/lib/tv-mode";
import { markTvBootContentReady } from "@/lib/tv-boot-ready";
import {
  clearStaleChunkReloadGuard,
  installStaleChunkRecovery,
} from "@/lib/stale-chunk-recovery";

function ProfileGateError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="fixed inset-0 z-[200] grid place-items-center bg-background px-4">
      <div className="max-w-sm rounded-2xl bg-card p-6 text-center shadow-2xl ring-1 ring-border/70">
        <h1 className="text-lg font-bold">Profiles unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex h-10 items-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

function ProfileGatedContent({ children }: { children: ReactNode }) {
  const { profiles, currentProfile, selected, loading, error, refresh } = useProfiles();

  useEffect(() => {
    if (error) markTvBootContentReady();
  }, [error]);

  if (loading) {
    return <div className="fixed inset-0 z-[200] bg-background" role="status" aria-label="Loading profiles" />;
  }
  if (error) {
    return <ProfileGateError message={error} onRetry={() => void refresh()} />;
  }
  if (profiles.length > 1 && !selected) {
    return <ProfileChooser mode="gate" />;
  }

  return <Fragment key={currentProfile?.id ?? 0}>{children}</Fragment>;
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const isTvMode = useTvMode();

  useEffect(() => {
    installStaleChunkRecovery();
    const timer = window.setTimeout(clearStaleChunkReloadGuard, 5_000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      <AuthProvider>
        <ProfileProvider>
          <ProfileGatedContent>
            <SubtitleStylesProvider>
              <ThemeMusicSettingsProvider>
                <AudioUnlock />
                <UpdateStatusProvider>
                  <UpdateModal />
                  <TvBootReadyProvider>
                    <ScanStatusProvider>
                      {isTvMode ? (
                        <TvShell>{children}</TvShell>
                      ) : (
                        <div data-web-only>
                          <a
                            href="#main-content"
                            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-3 focus:font-semibold focus:text-primary-foreground"
                          >
                            Skip to content
                          </a>
                          <PwaRegister />
                          <Navbar />
                          <PwaInstallBanner />
                          <main id="main-content" tabIndex={-1} className="catalog-ui">{children}</main>
                        </div>
                      )}
                    </ScanStatusProvider>
                  </TvBootReadyProvider>
                </UpdateStatusProvider>
              </ThemeMusicSettingsProvider>
            </SubtitleStylesProvider>
          </ProfileGatedContent>
        </ProfileProvider>
      </AuthProvider>
      <TvServerUnreachableOverlay />
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <TvModeProvider>
      <ServerConnectionProvider>
        <AppShellInner>{children}</AppShellInner>
      </ServerConnectionProvider>
    </TvModeProvider>
  );
}
