import { describe, expect, it, vi } from "vitest";
import { isAirPlayActive, isAirPlaySupported, showAirPlayPicker } from "./airplay";

describe("AirPlay capability helpers", () => {
  it("does not report partial or unsupported video implementations", () => {
    expect(isAirPlaySupported(null)).toBe(false);
    expect(isAirPlaySupported({})).toBe(false);
    expect(isAirPlaySupported({ webkitCurrentPlaybackTargetIsWireless: true })).toBe(false);
  });

  it("opens the native picker only on a supporting WebKit video", () => {
    const picker = vi.fn();
    const video = {
      webkitShowPlaybackTargetPicker: picker,
      webkitCurrentPlaybackTargetIsWireless: true,
    };
    expect(isAirPlaySupported(video)).toBe(true);
    expect(isAirPlayActive(video)).toBe(true);
    expect(showAirPlayPicker(video)).toBe(true);
    expect(picker).toHaveBeenCalledOnce();
    expect(showAirPlayPicker({})).toBe(false);
  });

  it("reports an inactive supported route", () => {
    const video = {
      webkitShowPlaybackTargetPicker: vi.fn(),
      webkitCurrentPlaybackTargetIsWireless: false,
    };
    expect(isAirPlaySupported(video)).toBe(true);
    expect(isAirPlayActive(video)).toBe(false);
  });
});
