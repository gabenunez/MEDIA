"use client";

import { useEffect, type ReactNode } from "react";
import { AuthProvider } from "@/components/auth-gate";
import { ProfileProvider } from "@/components/profile-provider";
import { ProfileGatedContent } from "@/components/profile-gated-content";
import { AudioUnlock } from "@/components/audio-unlock";
import { PwaRegister } from "@/components/pwa-register";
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
import {
  clearStaleChunkReloadGuard,
  installStaleChunkRecovery,
} from "@/lib/stale-chunk-recovery";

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
