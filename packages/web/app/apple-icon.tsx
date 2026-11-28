import { ImageResponse } from "next/og";
import { MEDIA_BANG_COLOR } from "@/lib/media-brand";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0c1415",
          color: "#2fffe5",
          fontSize: 92,
          fontWeight: 900,
          letterSpacing: "-0.06em",
        }}
      >
        <span>M</span><span style={{ color: MEDIA_BANG_COLOR }}>!</span>
      </div>
    ),
    size,
  );
}
