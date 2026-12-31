import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ReactNode } from "react";
import { ImageResponse } from "next/og";
import { IS_BETA } from "@/lib/content";

export const OG_IMAGE_SIZE = { width: 1200, height: 630 };
export const OG_IMAGE_CONTENT_TYPE = "image/png";

export type OgVisual = "home" | "install" | "plex" | "changelog" | "why" | "docs" | "privacy";

interface OgImageOptions {
  eyebrow: string;
  titleLines: [string, string];
  accentLine?: 0 | 1;
  description: string;
  visual: OgVisual;
}

let fontsPromise: Promise<Array<{
  name: string;
  data: Buffer;
  weight: 400 | 600 | 900;
  style: "normal";
}>> | null = null;

async function loadFonts() {
  if (!fontsPromise) {
    const fontDir = path.join(process.cwd(), "assets", "fonts");
    fontsPromise = Promise.all([
      readFile(path.join(fontDir, "Inter-Regular.ttf")).then((data) => ({
        name: "Inter",
        data,
        weight: 400 as const,
        style: "normal" as const,
      })),
      readFile(path.join(fontDir, "Inter-SemiBold.ttf")).then((data) => ({
        name: "Inter",
        data,
        weight: 600 as const,
        style: "normal" as const,
      })),
      readFile(path.join(fontDir, "Inter-Black.ttf")).then((data) => ({
        name: "Inter",
        data,
        weight: 900 as const,
        style: "normal" as const,
      })),
    ]);
  }
  return fontsPromise;
}

const colors = {
  text: "#f4f1e8",
  muted: "#a8b6b4",
  cyan: "#2fffe5",
  cyanSoft: "#9ff5e9",
  lime: "#d9ff5c",
  line: "rgba(210, 239, 234, 0.13)",
};

function Brand() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          fontSize: 44,
          fontWeight: 900,
          letterSpacing: -2.2,
          lineHeight: 1,
          color: colors.cyan,
        }}
      >
        MEDIA<span style={{ color: colors.lime }}>!</span>
      </div>
      {IS_BETA ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            padding: "6px 10px",
            borderRadius: 99,
            border: "1px solid rgba(217, 255, 92, 0.34)",
            background: "rgba(217, 255, 92, 0.1)",
            color: colors.lime,
            fontSize: 12,
            fontWeight: 900,
            letterSpacing: 1.5,
          }}
        >
          BETA
        </div>
      ) : null}
    </div>
  );
}

function Panel({ children, height }: { children: ReactNode; height: number }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 428,
        height,
        borderRadius: 32,
        overflow: "hidden",
        background: "linear-gradient(150deg, #102827 0%, #0b1718 58%, #071011 100%)",
        border: "1px solid rgba(47, 255, 229, 0.26)",
        boxShadow: "0 30px 70px rgba(0, 0, 0, 0.42)",
      }}
    >
      {children}
    </div>
  );
}

function HomeVisual() {
  return (
    <Panel height={384}>
      <div
        style={{
          position: "relative",
          display: "flex",
          height: 168,
          overflow: "hidden",
          background: "linear-gradient(135deg, #173f3c 0%, #0f2b2a 48%, #0b191a 100%)",
        }}
      >
        <div
          style={{
            position: "absolute",
            display: "flex",
            width: 286,
            height: 286,
            right: -10,
            top: -108,
            borderRadius: 999,
            border: "2px solid rgba(159, 245, 233, 0.12)",
          }}
        />
        <div
          style={{
            position: "absolute",
            display: "flex",
            width: 190,
            height: 190,
            right: 38,
            top: -56,
            borderRadius: 999,
            background:
              "radial-gradient(circle at 35% 35%, rgba(217, 255, 92, 0.95) 0%, rgba(217, 255, 92, 0.36) 38%, rgba(47, 255, 229, 0.06) 72%)",
            border: "1px solid rgba(217, 255, 92, 0.32)",
          }}
        />
        <div
          style={{
            position: "absolute",
            display: "flex",
            width: 440,
            height: 2,
            left: -28,
            top: 130,
            background: "rgba(159, 245, 233, 0.2)",
            transform: "rotate(-9deg)",
          }}
        />
        <div
          style={{
            position: "absolute",
            display: "flex",
            width: 180,
            height: 180,
            left: 50,
            bottom: -108,
            borderRadius: 999,
            border: "1px solid rgba(47, 255, 229, 0.18)",
          }}
        />
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "22px 28px 24px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 15, fontWeight: 600, letterSpacing: 1.8, color: colors.cyan }}>
            CONTINUE WATCHING
          </span>
          <span style={{ fontSize: 17, fontWeight: 600, color: colors.cyanSoft }}>56%</span>
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 8,
            fontSize: 46,
            fontWeight: 900,
            letterSpacing: -2.6,
            lineHeight: 1,
            color: colors.text,
          }}
        >
          Orbit Lab
        </div>
        <div style={{ display: "flex", marginTop: 8, fontSize: 20, color: colors.muted }}>
          S1 E1 · First Light
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 18, marginTop: "auto" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "10px 22px",
              borderRadius: 14,
              background: colors.cyan,
              color: "#041816",
              fontSize: 20,
              fontWeight: 800,
            }}
          >
            Play
          </div>
          <div
            style={{
              display: "flex",
              flex: 1,
              height: 8,
              borderRadius: 99,
              overflow: "hidden",
              background: "rgba(244, 241, 232, 0.11)",
            }}
          >
            <div
              style={{
                display: "flex",
                width: "56%",
                height: 8,
                borderRadius: 99,
                background: colors.cyan,
              }}
            />
          </div>
        </div>
      </div>
    </Panel>
  );
}

function InstallVisual() {
  return (
    <Panel height={328}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          height: 50,
          padding: "0 24px",
          background: "rgba(244, 241, 232, 0.03)",
          borderBottom: `1px solid ${colors.line}`,
        }}
      >
        <div style={{ display: "flex", width: 11, height: 11, borderRadius: 99, background: "#ff6b6b" }} />
        <div style={{ display: "flex", width: 11, height: 11, borderRadius: 99, background: "#ffd166" }} />
        <div style={{ display: "flex", width: 11, height: 11, borderRadius: 99, background: colors.cyan }} />
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          justifyContent: "center",
          gap: 20,
          padding: "28px 30px",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span style={{ fontSize: 22, fontWeight: 600, color: colors.lime }}>$</span>
          <span style={{ fontSize: 27, fontWeight: 600, letterSpacing: -0.4, color: colors.text }}>
            docker compose up -d
          </span>
        </div>
        <div style={{ display: "flex", height: 1, background: colors.line }} />
        <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
          <div
            style={{
              display: "flex",
              width: 11,
              height: 11,
              borderRadius: 99,
              background: colors.lime,
              boxShadow: "0 0 18px rgba(217, 255, 92, 0.55)",
            }}
          />
          <span style={{ fontSize: 29, fontWeight: 800, letterSpacing: -0.5, color: colors.cyan }}>
            Ready on :1818
          </span>
        </div>
      </div>
    </Panel>
  );
}

function PlexVisual() {
  const rows = ["Resume points", "Watched status", "Folders stay put"];
  return (
    <Panel height={330}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "34px 30px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "baseline",
            gap: 9,
            fontSize: 39,
            fontWeight: 900,
            letterSpacing: -1.7,
            lineHeight: 1,
          }}
        >
          <span style={{ color: colors.muted }}>PLEX</span>
          <span style={{ color: colors.cyan }}>→</span>
          <span style={{ color: colors.cyan }}>MEDIA</span>
          <span style={{ color: colors.lime }}>!</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18, marginTop: 32 }}>
          {rows.map((row, index) => (
            <div key={row} style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div
                style={{
                  display: "flex",
                  width: 10,
                  height: 10,
                  borderRadius: 99,
                  background: index === 2 ? colors.cyan : colors.lime,
                }}
              />
              <span style={{ fontSize: 27, fontWeight: 700, color: colors.text }}>{row}</span>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function ChangelogVisual() {
  const releases = [
    { version: "v1.1.10-beta.5", label: "Instant dashboard skeletons on refresh", color: colors.lime },
    { version: "v1.1.10-beta.4", label: "TV profile sign-up and PIN redirect", color: colors.cyanSoft },
    { version: "v1.1.10-beta.3", label: "Owner updates and mobile pairing polish", color: colors.cyan }
  ];
  return (
    <Panel height={348}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "20px 30px" }}>
        {releases.map((release, index) => (
          <div
            key={release.version}
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              justifyContent: "center",
              borderBottom: index < releases.length - 1 ? `1px solid ${colors.line}` : "none",
            }}
          >
            <span style={{ fontSize: 24, fontWeight: 900, letterSpacing: -0.4, color: release.color }}>
              {release.version}
            </span>
            <span style={{ marginTop: 6, fontSize: 21, fontWeight: 600, color: colors.text }}>
              {release.label}
            </span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function WhyVisual() {
  return (
    <Panel height={330}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          justifyContent: "space-between",
          padding: "30px 34px",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", marginTop: 6 }}>
          <span style={{ fontSize: 74, fontWeight: 900, letterSpacing: -4, color: colors.muted }}>$</span>
          <span
            style={{
              fontSize: 162,
              fontWeight: 900,
              letterSpacing: -9,
              lineHeight: 0.85,
              color: colors.lime,
            }}
          >
            0
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ display: "flex", width: 10, height: 10, borderRadius: 99, background: colors.cyan }} />
          <span style={{ fontSize: 24, fontWeight: 700, color: colors.text }}>Open source · MIT licensed</span>
        </div>
      </div>
    </Panel>
  );
}

function DocsVisual() {
  const topics = ["Remote access", "Playback & subtitles", "Backups & updates"];
  return (
    <Panel height={338}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "18px 30px" }}>
        {topics.map((topic, index) => (
          <div
            key={topic}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flex: 1,
              borderBottom: index < topics.length - 1 ? `1px solid ${colors.line}` : "none",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <span style={{ fontSize: 19, fontWeight: 900, color: colors.cyan }}>0{index + 1}</span>
              <span style={{ fontSize: 25, fontWeight: 700, color: colors.text }}>{topic}</span>
            </div>
            <span style={{ fontSize: 24, fontWeight: 600, color: colors.cyan }}>→</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function PrivacyVisual() {
  return (
    <Panel height={330}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          justifyContent: "space-between",
          padding: "30px 34px",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", marginTop: 4 }}>
          <span
            style={{
              fontSize: 164,
              fontWeight: 900,
              letterSpacing: -8,
              lineHeight: 0.85,
              color: colors.cyan,
            }}
          >
            0
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ display: "flex", width: 10, height: 10, borderRadius: 99, background: colors.lime }} />
          <span style={{ fontSize: 28, fontWeight: 700, color: colors.text }}>cloud accounts</span>
        </div>
      </div>
    </Panel>
  );
}

function Visual({ visual }: { visual: OgVisual }) {
  if (visual === "install") return <InstallVisual />;
  if (visual === "plex") return <PlexVisual />;
  if (visual === "changelog") return <ChangelogVisual />;
  if (visual === "why") return <WhyVisual />;
  if (visual === "docs") return <DocsVisual />;
  if (visual === "privacy") return <PrivacyVisual />;
  return <HomeVisual />;
}

export async function createOgImage({
  eyebrow,
  titleLines,
  accentLine = 1,
  description,
  visual,
}: OgImageOptions) {
  const fonts = await loadFonts();
  return new ImageResponse(
    (
      <div
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          padding: "52px 60px 54px",
          overflow: "hidden",
          background:
            "radial-gradient(circle at 78% 48%, rgba(47, 255, 229, 0.16) 0%, rgba(47, 255, 229, 0) 40%), linear-gradient(135deg, #071011 0%, #050a0b 58%, #061011 100%)",
          color: colors.text,
          fontFamily: "Inter",
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <Brand />
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 36,
            flex: 1,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", width: 616 }}>
            <div
              style={{
                display: "flex",
                fontSize: 18,
                fontWeight: 600,
                letterSpacing: 2.6,
                textTransform: "uppercase",
                color: colors.cyan,
              }}
            >
              {eyebrow}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                marginTop: 18,
                fontSize: 84,
                fontWeight: 900,
                letterSpacing: -5,
                lineHeight: 0.95,
              }}
            >
              {titleLines.map((line, index) => (
                <span key={line} style={{ color: index === accentLine ? colors.cyanSoft : colors.text }}>
                  {line}
                </span>
              ))}
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 26,
                maxWidth: 556,
                fontSize: 26,
                fontWeight: 400,
                lineHeight: 1.42,
                color: colors.muted,
              }}
            >
              {description}
            </div>
          </div>
          <Visual visual={visual} />
        </div>
      </div>
    ),
    {
      ...OG_IMAGE_SIZE,
      fonts,
    },
  );
}
