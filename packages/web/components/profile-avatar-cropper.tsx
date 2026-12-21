"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, RotateCcw, X } from "lucide-react";
import { profileAvatarColorClass } from "@/components/profile-avatar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const VIEWPORT_SIZE = 288;
const OUTPUT_SIZE = 512;
const PREVIEW_SIZE = 72;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

type ImageSize = { width: number; height: number };
type Offset = { x: number; y: number };

async function encodeCroppedCanvas(
  canvas: HTMLCanvasElement,
): Promise<{ blob: Blob; extension: "png" }> {
  const png = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  if (png) return { blob: png, extension: "png" };
  throw new Error("Could not crop this image.");
}

export function ProfileAvatarCropper({
  file,
  previewName,
  previewColor,
  onApply,
  onCancel,
}: {
  file: File;
  previewName: string;
  previewColor: string;
  onApply: (file: File, previewUrl: string) => void;
  onCancel: () => void;
}) {
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [imageSize, setImageSize] = useState<ImageSize | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const cancelRef = useRef(onCancel);
  const processingRef = useRef(processing);
  const previewUrlRef = useRef<string | null>(null);
  cancelRef.current = onCancel;
  processingRef.current = processing;

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    setImageSize(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !processingRef.current) cancelRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const baseScale = imageSize
    ? Math.max(VIEWPORT_SIZE / imageSize.width, VIEWPORT_SIZE / imageSize.height)
    : 0;
  const scale = baseScale * zoom;
  const displayWidth = imageSize ? imageSize.width * scale : 0;
  const displayHeight = imageSize ? imageSize.height * scale : 0;
  const previewScale = PREVIEW_SIZE / VIEWPORT_SIZE;

  function clampOffset(x: number, y: number, nextZoom = zoom): Offset {
    if (!imageSize) return { x: 0, y: 0 };
    const nextScale = Math.max(
      VIEWPORT_SIZE / imageSize.width,
      VIEWPORT_SIZE / imageSize.height,
    ) * nextZoom;
    const maxX = Math.max(0, (imageSize.width * nextScale - VIEWPORT_SIZE) / 2);
    const maxY = Math.max(0, (imageSize.height * nextScale - VIEWPORT_SIZE) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }

  function changeZoom(value: number) {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
    setZoom(nextZoom);
    setOffset((current) => clampOffset(current.x, current.y, nextZoom));
  }

  function resetCrop() {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }

  async function applyCrop() {
    if (!imageSize || !imageRef.current || processing) return;
    setProcessing(true);
    setError(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser could not crop this image.");

      const cropSize = VIEWPORT_SIZE / scale;
      const sourceX = imageSize.width / 2 - offset.x / scale - cropSize / 2;
      const sourceY = imageSize.height / 2 - offset.y / scale - cropSize / 2;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(
        imageRef.current,
        sourceX,
        sourceY,
        cropSize,
        cropSize,
        0,
        0,
        OUTPUT_SIZE,
        OUTPUT_SIZE,
      );

      const { blob, extension } = await encodeCroppedCanvas(canvas);
      const baseName = file.name.replace(/\.[^.]+$/, "") || "profile-picture";
      const croppedFile = new File(
        [blob],
        `${baseName}-cropped.${extension}`,
        { type: blob.type || `image/${extension}` },
      );
      const previewUrl = URL.createObjectURL(croppedFile);
      previewUrlRef.current = previewUrl;
      onApply(croppedFile, previewUrl);
      previewUrlRef.current = null;
    } catch (err) {
      setProcessing(false);
      setError(err instanceof Error ? err.message : "Could not crop this image.");
    }
  }

  function startDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!imageSize || processing) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
    setDragging(true);
  }

  function moveDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    setOffset(clampOffset(
      drag.originX + event.clientX - drag.startX,
      drag.originY + event.clientY - drag.startY,
    ));
  }

  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  }

  const imageTransform = `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`;
  const previewTransform = `translate(calc(-50% + ${offset.x * previewScale}px), calc(-50% + ${offset.y * previewScale}px))`;
  const previewReady = Boolean(sourceUrl && imageSize);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:p-4"
      role="presentation"
      onClick={() => {
        if (!processing) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-picture-crop-title"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="my-auto w-full max-w-xl rounded-3xl bg-card p-4 shadow-2xl ring-1 ring-border/80 outline-none sm:p-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Profile picture</p>
            <h2 id="profile-picture-crop-title" className="mt-1 text-lg font-bold">Crop your photo</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Drag to reposition and zoom until it looks right.
            </p>
          </div>
          <button
            type="button"
            aria-label="Cancel crop"
            disabled={processing}
            onClick={onCancel}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          <div
            className={cn(
              "relative shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br shadow-inner ring-1 ring-border/70",
              profileAvatarColorClass(previewColor),
              dragging ? "cursor-grabbing" : "cursor-grab",
            )}
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE, touchAction: "none" }}
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {sourceUrl ? (
              <img
                ref={imageRef}
                src={sourceUrl}
                alt=""
                draggable={false}
                onLoad={(event) => {
                  const { naturalWidth, naturalHeight } = event.currentTarget;
                  if (!naturalWidth || !naturalHeight) {
                    setError("Could not read that image. Try another file.");
                    return;
                  }
                  setImageSize({ width: naturalWidth, height: naturalHeight });
                  resetCrop();
                }}
                onError={() => setError("Could not read that image. Try another file.")}
                className={cn(
                  "pointer-events-none absolute left-1/2 top-1/2 max-h-none max-w-none select-none",
                  imageSize ? "opacity-100" : "opacity-0",
                )}
                style={imageSize ? {
                  width: displayWidth,
                  height: displayHeight,
                  transform: imageTransform,
                } : undefined}
              />
            ) : null}
            <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/25">
              <span className="absolute inset-y-0 left-1/3 w-px bg-white/15" />
              <span className="absolute inset-y-0 left-2/3 w-px bg-white/15" />
              <span className="absolute inset-x-0 top-1/3 h-px bg-white/15" />
              <span className="absolute inset-x-0 top-2/3 h-px bg-white/15" />
            </div>
            {!imageSize && !error ? (
              <span className="absolute inset-0 grid place-items-center bg-black/25 text-white/80">
                <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
              </span>
            ) : null}
          </div>

          <div className="flex w-full flex-1 flex-col items-center justify-center rounded-2xl bg-muted/30 p-4 sm:min-h-[288px]">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Preview</p>
            <div
              data-testid="profile-avatar-crop-preview"
              className={cn(
                "relative mt-3 overflow-hidden rounded-[28%] bg-gradient-to-br shadow-[inset_0_0_0_1px_rgba(255,255,255,0.16)]",
                profileAvatarColorClass(previewColor),
              )}
              style={{ width: PREVIEW_SIZE, height: PREVIEW_SIZE }}
            >
              {previewReady ? (
                <img
                  src={sourceUrl ?? undefined}
                  alt=""
                  draggable={false}
                  className="pointer-events-none absolute left-1/2 top-1/2 max-h-none max-w-none select-none"
                  style={{
                    width: displayWidth * previewScale,
                    height: displayHeight * previewScale,
                    transform: previewTransform,
                  }}
                />
              ) : null}
            </div>
            <p className="mt-3 max-w-[13rem] truncate text-xs font-semibold">{previewName.trim() || "Profile"}</p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">This is how your icon will appear.</p>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <label htmlFor="profile-picture-zoom" className="text-xs font-semibold">Zoom</label>
          <input
            id="profile-picture-zoom"
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            disabled={!imageSize || processing}
            onChange={(event) => changeZoom(Number(event.target.value))}
            className="min-w-0 flex-1 accent-primary"
          />
          <span className="w-10 text-right text-[11px] font-medium tabular-nums text-muted-foreground">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={!imageSize || processing}
            onClick={resetCrop}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold text-muted-foreground hover:bg-muted/60 hover:text-foreground disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset
          </button>
        </div>

        {error ? <p className="mt-3 text-xs text-red-400" role="alert">{error}</p> : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={processing} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" disabled={!imageSize || processing} onClick={() => void applyCrop()}>
            {processing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            Apply crop
          </Button>
        </div>
      </div>
    </div>
  );
}
