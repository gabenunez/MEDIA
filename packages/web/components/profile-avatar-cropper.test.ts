import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProfileAvatarCropper } from "./profile-avatar-cropper";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("ProfileAvatarCropper", () => {
  it("zooms, previews the final crop, and exports the visible square", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const createObjectURL = vi.spyOn(URL, "createObjectURL")
      .mockReturnValueOnce("blob:source")
      .mockReturnValueOnce("blob:cropped");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: "low",
    } as unknown as CanvasRenderingContext2D);
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback, type) => {
      callback(new Blob(["cropped"], { type: type === "image/png" ? "image/png" : "unsupported" }));
    });
    const onApply = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const file = new File(["source"], "family.png", { type: "image/png" });

    try {
      await act(async () => {
        root.render(createElement(ProfileAvatarCropper, {
          file,
          previewName: "Gabe",
          previewColor: "cyan",
          onApply,
          onCancel: vi.fn(),
        }));
      });

      const cropImage = container.querySelector<HTMLImageElement>('[role="dialog"] img')!;
      Object.defineProperty(cropImage, "naturalWidth", { value: 1200, configurable: true });
      Object.defineProperty(cropImage, "naturalHeight", { value: 800, configurable: true });
      await act(async () => cropImage.dispatchEvent(new Event("load")));

      expect(container.textContent).toContain("This is how your icon will appear.");
      const zoom = container.querySelector<HTMLInputElement>("#profile-picture-zoom")!;
      const setValue = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )?.set;
      await act(async () => {
        setValue?.call(zoom, "2");
        zoom.dispatchEvent(new Event("input", { bubbles: true }));
        zoom.dispatchEvent(new Event("change", { bubbles: true }));
      });

      expect(container.textContent).toContain("200%");
      const previewImage = container.querySelector<HTMLImageElement>(
        '[data-testid="profile-avatar-crop-preview"] img',
      )!;
      expect(previewImage.style.width).toBe("216px");
      expect(previewImage.style.height).toBe("144px");

      const apply = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Apply crop");
      await act(async () => apply?.click());
      await act(async () => { await Promise.resolve(); });

      expect(drawImage).toHaveBeenCalledTimes(1);
      expect(drawImage.mock.calls[0]?.slice(1)).toEqual([400, 200, 400, 400, 0, 0, 512, 512]);
      expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/png");
      expect(onApply).toHaveBeenCalledWith(expect.any(File), "blob:cropped");
      expect(onApply.mock.calls[0]?.[0]).toMatchObject({
        name: "family-cropped.png",
        type: "image/png",
      });
      expect(createObjectURL).toHaveBeenCalledTimes(2);
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
