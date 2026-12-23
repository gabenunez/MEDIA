import { MEDIA_BANG_COLOR } from "@/lib/media-brand";
import { cn } from "@/lib/utils";

const markProps = {
  fill: "var(--media-brand-cyan, #2fffe5)",
  fontSize: 11.5,
  fontWeight: 900 as const,
  fontFamily: "system-ui, sans-serif",
};

export function MediaWordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn("whitespace-nowrap", className)}
      style={{
        color: "var(--media-brand-cyan, #2fffe5)",
        fontFamily: "system-ui, sans-serif",
        fontWeight: 900,
        letterSpacing: "-0.055em",
        lineHeight: 1,
      }}
      aria-hidden
    >
      MEDIA<span style={{ color: MEDIA_BANG_COLOR }}>!</span>
    </span>
  );
}

export function MediaIcon({
  className,
  background = true,
  /** Single centered "M!" — better optical alignment in square slots (TV sidebar). */
  combined = false,
}: {
  className?: string;
  /** Rounded tile behind the mark — off for TV sidebar where the rail is the backdrop. */
  background?: boolean;
  combined?: boolean;
}) {
  if (!background) {
    if (combined) {
      return (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          preserveAspectRatio="xMidYMid meet"
          className={cn("block shrink-0", className)}
          aria-hidden
        >
          <text
            x="12"
            y="12"
            textAnchor="middle"
            dominantBaseline="central"
            {...markProps}
            fontSize={15}
          >
            M<tspan fill={MEDIA_BANG_COLOR}>!</tspan>
          </text>
        </svg>
      );
    }

    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        preserveAspectRatio="xMidYMid meet"
        className={cn("block shrink-0", className)}
        aria-hidden
      >
        <g transform="translate(12 12)">
          <text
            x="-3.5"
            y="0"
            textAnchor="middle"
            dominantBaseline="central"
            {...markProps}
          >
            M
          </text>
          <g className="origin-[3.5px_0px] transition-transform duration-200 ease-out motion-reduce:transition-none md:group-hover:-translate-y-px">
            <text
              x="3.5"
              y="0"
              textAnchor="middle"
              dominantBaseline="central"
              {...markProps}
              fill={MEDIA_BANG_COLOR}
            >
              !
            </text>
          </g>
        </g>
      </svg>
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="none"
      className={cn("block shrink-0", className)}
      aria-hidden
    >
      <rect x="6" y="6" width="20" height="20" rx="5" fill="#0c1415" />
      <text x="12.5" y="19.5" textAnchor="middle" {...markProps}>
        M
      </text>
      <g className="origin-[20.5px_19.5px] transition-transform duration-200 ease-out motion-reduce:transition-none md:group-hover:-translate-y-1">
        <text x="20.5" y="19.5" textAnchor="middle" {...markProps} fill={MEDIA_BANG_COLOR}>
          !
        </text>
      </g>
    </svg>
  );
}
