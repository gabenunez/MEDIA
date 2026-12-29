import { readFile } from "node:fs/promises";
import path from "node:path";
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
  chips: string[];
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
  background: "#050a0b",
  surface: "#0b1516",
  surfaceBright: "#102323",
  text: "#f4f1e8",
  muted: "#a8b6b4",
  cyan: "#2fffe5",
  cyanSoft: "#9ff5e9",
  lime: "#d9ff5c",
  line: "rgba(210, 239, 234, 0.14)",
};

function Brand() {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          fontSize: 35,
          fontWeight: 900,
          letterSpacing: -1.8,
          lineHeight: 1,
          color: colors.cyan,
        }}
      >
        MEDIA<span style={{ color: colors.lime }}>!</span>
      </div>
      {IS_BETA ? (
        <div
          style={{
            padding: "5px 9px",
            borderRadius: 99,
            border: "1px solid rgba(217, 255, 92, 0.34)",
            background: "rgba(217, 255, 92, 0.1)",
            color: colors.lime,
            fontSize: 10.5,
            fontWeight: 900,
            letterSpacing: 1.4,
          }}
        >
          BETA
        </div>
      ) : null}
      <div
        style={{
          width: 1,
          height: 24,
          background: colors.line,
        }}
      />
      <div
        style={{
          fontSize: 15,
          fontWeight: 600,
          letterSpacing: 2.3,
          textTransform: "uppercase",
          color: colors.muted,
        }}
      >
        Self-hosted media
      </div>
    </div>
  );
}

function HomeVisual() {
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 430,
        height: 388,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 14,
          right: 0,
          width: 260,
          height: 260,
          borderRadius: 999,
          background: "rgba(47, 255, 229, 0.07)",
          border: "1px solid rgba(47, 255, 229, 0.15)",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: 22,
          bottom: 4,
          width: 150,
          height: 150,
          borderRadius: 999,
          background: "rgba(217, 255, 92, 0.06)",
          border: "1px solid rgba(217, 255, 92, 0.16)",
        }}
      />
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          width: 402,
          height: 328,
          padding: "30px 30px 26px",
          borderRadius: 30,
          background: "linear-gradient(145deg, #122b2a 0%, #0b1718 58%, #080f10 100%)",
          border: "1px solid rgba(47, 255, 229, 0.28)",
          boxShadow: "0 28px 70px rgba(0, 0, 0, 0.45)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 600,
              letterSpacing: 2.1,
              color: colors.cyan,
            }}
          >
            PICK UP WHERE YOU LEFT OFF
          </div>
          <div
            style={{
              padding: "5px 10px",
              borderRadius: 99,
              border: "1px solid rgba(47, 255, 229, 0.24)",
              background: "rgba(47, 255, 229, 0.08)",
              color: colors.cyan,
              fontSize: 10.5,
              fontWeight: 600,
              letterSpacing: 1.1,
            }}
          >
            SERIES
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", marginTop: 27 }}>
          <div
            style={{
              fontSize: 50,
              fontWeight: 900,
              letterSpacing: -2.9,
              lineHeight: 1.05,
            }}
          >
            Severance
          </div>
          <div style={{ marginTop: 13, fontSize: 15.5, color: colors.muted }}>
            S2E1 · Good News About Hell
          </div>
          <div style={{ marginTop: 7, fontSize: 16, fontWeight: 600, color: colors.text }}>
            44 min left
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 11, marginTop: 26 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "11px 22px",
              borderRadius: 12,
              background: colors.cyan,
              color: "#041816",
              fontSize: 16,
              fontWeight: 600,
            }}
          >
            Resume
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "11px 20px",
              borderRadius: 12,
              background: "rgba(244, 241, 232, 0.07)",
              color: colors.text,
              fontSize: 16,
              fontWeight: 600,
              border: `1px solid ${colors.line}`,
            }}
          >
            Details
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: "auto" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: 10.5,
              fontWeight: 600,
              letterSpacing: 1.3,
              color: colors.muted,
            }}
          >
            <span>WATCH PROGRESS</span>
            <span style={{ color: colors.cyan }}>56%</span>
          </div>
          <div
            style={{
              width: "100%",
              height: 5,
              borderRadius: 99,
              background: "rgba(244, 241, 232, 0.12)",
              display: "flex",
            }}
          >
            <div
              style={{
                width: "56%",
                height: 5,
                borderRadius: 99,
                background: colors.cyan,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function InstallVisual() {
  const lines = [
    { prompt: "$", text: "docker compose up -d", color: colors.text },
    { prompt: ">", text: "Pulling ghcr.io/gabenunez/media", color: colors.muted },
    { prompt: ">", text: "MEDIA! ready on port 1818", color: colors.cyan },
    { prompt: "$", text: "open http://localhost:1818", color: colors.text },
  ];

  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 430, height: 388 }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          bottom: 6,
          width: 230,
          height: 230,
          borderRadius: 999,
          background: "rgba(47, 255, 229, 0.07)",
          border: "1px solid rgba(47, 255, 229, 0.14)",
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 404,
          height: 306,
          borderRadius: 26,
          overflow: "hidden",
          background: "#071011",
          border: "1px solid rgba(47, 255, 229, 0.28)",
          boxShadow: "0 30px 80px rgba(0, 0, 0, 0.5)",
          transform: "rotate(1.8deg)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 9,
            height: 48,
            padding: "0 20px",
            borderBottom: "1px solid rgba(210, 239, 234, 0.11)",
            background: "#0b1718",
          }}
        >
          <div style={{ width: 10, height: 10, borderRadius: 99, background: "#ff6b6b" }} />
          <div style={{ width: 10, height: 10, borderRadius: 99, background: "#ffd166" }} />
          <div style={{ width: 10, height: 10, borderRadius: 99, background: colors.cyan }} />
          <div style={{ marginLeft: 9, fontSize: 13, color: colors.muted, letterSpacing: 0.5 }}>
            media-server — install
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: "25px 24px" }}>
          {lines.map((line, index) => (
            <div key={line.text} style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ width: 15, color: index === 0 || index === 3 ? colors.lime : colors.cyan, fontSize: 17, fontWeight: 600 }}>
                {line.prompt}
              </span>
              <span style={{ color: line.color, fontSize: 16, fontWeight: index === 2 ? 600 : 400 }}>
                {line.text}
              </span>
            </div>
          ))}
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: "auto",
            padding: "17px 22px",
            borderTop: "1px solid rgba(210, 239, 234, 0.11)",
            background: "rgba(47, 255, 229, 0.05)",
          }}
        >
          <span style={{ fontSize: 13, color: colors.muted, letterSpacing: 1.5 }}>QUICK SETUP</span>
          <span style={{ fontSize: 14, color: colors.cyan, fontWeight: 600 }}>Docker · Linux · Source</span>
        </div>
      </div>
    </div>
  );
}

function PlexVisual() {
  const rows = ["Resume points", "Watched status", "Folders stay in place"];
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 430, height: 388 }}>
      <div
        style={{
          position: "absolute",
          top: 22,
          left: 8,
          width: 230,
          height: 230,
          borderRadius: 999,
          background: "rgba(217, 255, 92, 0.06)",
          border: "1px solid rgba(217, 255, 92, 0.14)",
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 388,
          height: 298,
          padding: 30,
          borderRadius: 30,
          background: "linear-gradient(150deg, #102827 0%, #0b1718 62%, #071011 100%)",
          border: "1px solid rgba(217, 255, 92, 0.25)",
          boxShadow: "0 30px 80px rgba(0, 0, 0, 0.48)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
            <span style={{ color: colors.muted, fontSize: 24, fontWeight: 900, letterSpacing: -1 }}>PLEX</span>
            <span style={{ color: colors.cyan, fontSize: 22 }}>→</span>
            <span style={{ color: colors.cyan, fontSize: 24, fontWeight: 900, letterSpacing: -1 }}>MEDIA</span>
            <span style={{ color: colors.lime, fontSize: 24, fontWeight: 900 }}>!</span>
          </div>
          <div
            style={{
              padding: "7px 12px",
              borderRadius: 99,
              background: "rgba(217, 255, 92, 0.1)",
              color: colors.lime,
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: 1.4,
            }}
          >
            IMPORT
          </div>
        </div>
        <div style={{ marginTop: 32, fontSize: 15, color: colors.muted, letterSpacing: 1.2, fontWeight: 600 }}>
          WATCH HISTORY TRANSFER
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 22 }}>
          {rows.map((row, index) => (
            <div key={row} style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div
                style={{
                  width: 27,
                  height: 27,
                  borderRadius: 99,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: index === 2 ? "rgba(47, 255, 229, 0.13)" : "rgba(217, 255, 92, 0.14)",
                  border: `1px solid ${index === 2 ? "rgba(47, 255, 229, 0.32)" : "rgba(217, 255, 92, 0.34)"}`,
                }}
              >
                <div
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 99,
                    background: index === 2 ? colors.cyan : colors.lime,
                  }}
                />
              </div>
              <span style={{ fontSize: 18, fontWeight: 600, color: colors.text }}>{row}</span>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: "auto" }}>
          <div style={{ height: 5, flex: 1, borderRadius: 99, background: colors.cyan }} />
          <div style={{ height: 5, flex: 1, borderRadius: 99, background: colors.cyan }} />
          <div style={{ height: 5, flex: 1, borderRadius: 99, background: "rgba(244, 241, 232, 0.13)" }} />
        </div>
      </div>
    </div>
  );
}

function ChangelogVisual() {
  const releases = [
    { version: "v1.1.8-beta.4", label: "Keeps Android TV subtitles, focus, and search options visible", color: colors.lime },
    { version: "v1.1.7", label: "Steadier Android TV playback and subtitle search", color: colors.cyan },
    { version: "v1.1.6", label: "More original 4K buffered on Android TV", color: colors.cyan },
  ];
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 430, height: 388 }}>
      <div
        style={{
          position: "absolute",
          right: 4,
          bottom: 20,
          width: 230,
          height: 230,
          borderRadius: 999,
          background: "rgba(47, 255, 229, 0.06)",
          border: "1px solid rgba(47, 255, 229, 0.13)",
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 392,
          height: 304,
          padding: 30,
          borderRadius: 30,
          background: "linear-gradient(150deg, #0f2423 0%, #091314 58%, #071011 100%)",
          border: "1px solid rgba(47, 255, 229, 0.24)",
          boxShadow: "0 30px 80px rgba(0, 0, 0, 0.48)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <div style={{ fontSize: 14, fontWeight: 600, letterSpacing: 1.8, color: colors.cyan }}>
            {IS_BETA ? "LATEST BETA RELEASES" : "LATEST RELEASES"}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 0, marginTop: 25 }}>
          {releases.map((release, index) => (
            <div key={release.version} style={{ display: "flex", alignItems: "stretch", minHeight: 64 }}>
              <div style={{ width: 28, display: "flex", flexDirection: "column", alignItems: "center" }}>
                <div
                  style={{
                    width: 13,
                    height: 13,
                    borderRadius: 99,
                    background: release.color,
                    boxShadow: `0 0 18px ${release.color}`,
                  }}
                />
                {index < releases.length - 1 ? (
                  <div style={{ width: 2, flex: 1, background: "rgba(47, 255, 229, 0.2)" }} />
                ) : null}
              </div>
              <div style={{ display: "flex", flexDirection: "column", paddingLeft: 13, paddingBottom: 20 }}>
                <span style={{ fontSize: 16, fontWeight: 900, color: release.color, letterSpacing: -0.3 }}>
                  {release.version}
                </span>
                <span style={{ marginTop: 4, fontSize: 16, fontWeight: 600, color: colors.text }}>
                  {release.label}
                </span>
              </div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 8, height: 8, borderRadius: 99, background: colors.lime }} />
          <span style={{ fontSize: 14, color: colors.muted }}>
            {IS_BETA ? "Beta builds published on GitHub" : "Published on GitHub with every release"}
          </span>
        </div>
      </div>
    </div>
  );
}

function WhyVisual() {
  const reasons = ["No subscription", "No paywall", "No account"];
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 430, height: 388 }}>
      <div
        style={{
          position: "absolute",
          right: 6,
          top: 22,
          width: 220,
          height: 220,
          borderRadius: 999,
          background: "rgba(47, 255, 229, 0.07)",
          border: "1px solid rgba(47, 255, 229, 0.15)",
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 382,
          height: 306,
          padding: 30,
          borderRadius: 30,
          background: "linear-gradient(150deg, #112928 0%, #0b1718 58%, #071011 100%)",
          border: "1px solid rgba(47, 255, 229, 0.26)",
          boxShadow: "0 30px 80px rgba(0, 0, 0, 0.48)",
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: 2, color: colors.cyan }}>THE REASON</div>
        <div style={{ marginTop: 14, display: "flex", alignItems: "flex-end", gap: 8 }}>
          <span style={{ fontSize: 70, fontWeight: 900, letterSpacing: -4.5, lineHeight: 0.95, color: colors.text }}>Free</span>
          <span style={{ marginBottom: 8, fontSize: 44, fontWeight: 900, color: colors.lime }}>.</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 23 }}>
          {reasons.map((reason, index) => (
            <div key={reason} style={{ display: "flex", alignItems: "center", gap: 11 }}>
              <div
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 99,
                  background: index === 0 ? colors.cyan : index === 1 ? colors.lime : colors.cyanSoft,
                }}
              />
              <span style={{ fontSize: 18, fontWeight: 600 }}>{reason}</span>
            </div>
          ))}
        </div>
        <div style={{ marginTop: "auto", fontSize: 14, color: colors.muted }}>
          A solid alternative with a good UI.
        </div>
      </div>
    </div>
  );
}

function DocsVisual() {
  const topics = ["Remote access & HTTPS", "Playback & transcoding", "Backups & updates", "Privacy & data"];
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 430, height: 388 }}>
      <div
        style={{
          position: "absolute",
          left: 4,
          bottom: 12,
          width: 230,
          height: 230,
          borderRadius: 999,
          background: "rgba(47, 255, 229, 0.06)",
          border: "1px solid rgba(47, 255, 229, 0.14)",
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 390,
          height: 306,
          padding: 29,
          borderRadius: 30,
          background: "linear-gradient(150deg, #102726 0%, #0a1617 62%, #071011 100%)",
          border: "1px solid rgba(47, 255, 229, 0.24)",
          boxShadow: "0 30px 80px rgba(0, 0, 0, 0.48)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ fontSize: 14, fontWeight: 600, letterSpacing: 1.8, color: colors.cyan }}>DOCUMENTATION & FAQ</span>
          <span style={{ padding: "6px 11px", borderRadius: 99, background: "rgba(217, 255, 92, 0.1)", color: colors.lime, fontSize: 11, fontWeight: 600 }}>QUICK ANSWERS</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 22, gap: 0 }}>
          {topics.map((topic, index) => (
            <div key={topic} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 43, borderBottom: index < topics.length - 1 ? "1px solid rgba(210, 239, 234, 0.1)" : "none" }}>
              <span style={{ fontSize: 12, fontWeight: 900, color: index === 0 ? colors.cyan : colors.muted }}>0{index + 1}</span>
              <span style={{ fontSize: 16, fontWeight: 600 }}>{topic}</span>
            </div>
          ))}
        </div>
        <div style={{ marginTop: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ width: 7, height: 7, borderRadius: 99, background: colors.cyan }} />
          <span style={{ fontSize: 13, color: colors.muted }}>Practical setup answers for your own server</span>
        </div>
      </div>
    </div>
  );
}

function PrivacyVisual() {
  const points = ["Media stays in your folders", "Library lives on your server", "External services are optional"];
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: 430, height: 388 }}>
      <div
        style={{
          position: "absolute",
          right: 10,
          top: 14,
          width: 240,
          height: 240,
          borderRadius: 999,
          background: "rgba(217, 255, 92, 0.055)",
          border: "1px solid rgba(217, 255, 92, 0.15)",
        }}
      />
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 392,
          height: 308,
          padding: 29,
          borderRadius: 30,
          background: "linear-gradient(150deg, #102725 0%, #0a1516 58%, #071011 100%)",
          border: "1px solid rgba(47, 255, 229, 0.24)",
          boxShadow: "0 30px 80px rgba(0, 0, 0, 0.48)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            style={{
              width: 50,
              height: 50,
              borderRadius: 15,
              background: "rgba(47, 255, 229, 0.1)",
              border: "1px solid rgba(47, 255, 229, 0.28)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: colors.cyan,
              fontSize: 27,
              fontWeight: 900,
            }}
          >
            M!
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: 1.8, color: colors.cyan }}>PRIVACY</span>
            <span style={{ marginTop: 3, fontSize: 22, fontWeight: 900, letterSpacing: -0.7 }}>Yours by design.</span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 25 }}>
          {points.map((point, index) => (
            <div key={point} style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 99,
                  background: index === 2 ? "rgba(47, 255, 229, 0.12)" : "rgba(217, 255, 92, 0.12)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <div style={{ width: 7, height: 7, borderRadius: 99, background: index === 2 ? colors.cyan : colors.lime }} />
              </div>
              <span style={{ fontSize: 16, fontWeight: 600 }}>{point}</span>
            </div>
          ))}
        </div>
        <div style={{ marginTop: "auto", fontSize: 13.5, color: colors.muted }}>
          No MEDIA! cloud account. No central library.
        </div>
      </div>
    </div>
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
  chips,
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
          padding: "54px 64px 46px",
          overflow: "hidden",
          background:
            "radial-gradient(circle at 82% 18%, rgba(47, 255, 229, 0.18) 0%, rgba(47, 255, 229, 0) 43%), radial-gradient(circle at 73% 100%, rgba(217, 255, 92, 0.08) 0%, rgba(217, 255, 92, 0) 35%), #050a0b",
          color: colors.text,
          fontFamily: "Inter",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            backgroundImage:
              "linear-gradient(rgba(210, 239, 234, 0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(210, 239, 234, 0.035) 1px, transparent 1px)",
            backgroundSize: "54px 54px",
          }}
        />
        <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Brand />
          <div style={{ fontSize: 15, fontWeight: 600, color: colors.muted, letterSpacing: 0.4 }}>
            projectmedia.app
          </div>
        </div>

        <div
          style={{
            position: "relative",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 40,
            flex: 1,
            paddingTop: 28,
          }}
        >
          <div style={{ width: 624, display: "flex", flexDirection: "column" }}>
            <div
              style={{
                fontSize: 15,
                fontWeight: 600,
                letterSpacing: 2.8,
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
                fontSize: 76,
                fontWeight: 900,
                letterSpacing: -4.5,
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
                marginTop: 23,
                maxWidth: 575,
                fontSize: 22,
                fontWeight: 400,
                lineHeight: 1.42,
                color: colors.muted,
              }}
            >
              {description}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 25 }}>
              {chips.map((chip, index) => (
                <div
                  key={chip}
                  style={{
                    padding: "8px 14px",
                    borderRadius: 99,
                    border: `1px solid ${index === 0 ? "rgba(47, 255, 229, 0.32)" : "rgba(210, 239, 234, 0.16)"}`,
                    background: index === 0 ? "rgba(47, 255, 229, 0.09)" : "rgba(11, 21, 22, 0.72)",
                    color: index === 0 ? colors.cyan : colors.text,
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                >
                  {chip}
                </div>
              ))}
            </div>
          </div>
          <Visual visual={visual} />
        </div>

        <div
          style={{
            position: "relative",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: 16,
            borderTop: "1px solid rgba(210, 239, 234, 0.12)",
            fontSize: 14,
            color: colors.muted,
          }}
        >
          <span>Your movies and TV. Your server. Your rules.</span>
          <span style={{ color: colors.cyan, fontWeight: 600 }}>github.com/gabenunez/MEDIA</span>
        </div>
      </div>
    ),
    {
      ...OG_IMAGE_SIZE,
      fonts,
    },
  );
}
