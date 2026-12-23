import Image from "next/image";
import { resolveProfileAvatarUrl } from "@/lib/profile-avatar-cache";
import { shouldSkipImageOptimizer } from "@/lib/next-image-url";
import { cn } from "@/lib/utils";

const AVATAR_CLASSES: Record<string, string> = {
  cyan: "from-[#75f7e6] via-[#2ed3c8] to-[#1c8f93]",
  amber: "from-[#ffe17d] via-[#ffb65b] to-[#f17367]",
  lime: "from-[#bce86e] via-[#6fd5a6] to-[#2b9b91]",
  violet: "from-[#d7b8ff] via-[#a483f4] to-[#6c56c9]",
  rose: "from-[#ffc3d0] via-[#f58aab] to-[#b55da0]",
  sky: "from-[#b4dcff] via-[#72b8f4] to-[#3b75c9]",
};

export function profileAvatarColorClass(color?: string): string {
  return AVATAR_CLASSES[color ?? "cyan"] ?? AVATAR_CLASSES.cyan;
}

export function profileInitial(name: string): string {
  return name.trim().slice(0, 1).toUpperCase() || "?";
}

export function ProfileAvatar({
  name,
  color = "cyan",
  src,
  className,
  textClassName,
}: {
  name: string;
  color?: string;
  src?: string | null;
  className?: string;
  textClassName?: string;
}) {
  const imageSrc = resolveProfileAvatarUrl(src);
  const skipOptimizer = Boolean(
    imageSrc && (
      imageSrc.startsWith("blob:") ||
      imageSrc.startsWith("data:") ||
      shouldSkipImageOptimizer(imageSrc)
    ),
  );

  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative grid aspect-square shrink-0 place-items-center overflow-hidden rounded-[28%] bg-gradient-to-br font-extrabold tracking-[-0.05em] text-[#071213] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16)]",
        profileAvatarColorClass(color),
        className,
      )}
    >
      {imageSrc ? (
        <Image
          src={imageSrc}
          alt=""
          fill
          sizes="96px"
          quality={80}
          loading="eager"
          fetchPriority="high"
          unoptimized={skipOptimizer}
          className="object-cover"
        />
      ) : (
        <>
          <span className={cn("relative z-[1] leading-none", textClassName)}>
            {profileInitial(name)}
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/25 via-transparent to-black/20"
          />
        </>
      )}
    </span>
  );
}
