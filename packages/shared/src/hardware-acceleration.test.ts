import { describe, expect, it } from "vitest";
import {
  hardwareAccelerationLabel,
  parseHardwareAccelerationBackend,
} from "./hardware-acceleration.js";

describe("hardware acceleration settings", () => {
  it("accepts supported backend names and rejects unknown values", () => {
    expect(parseHardwareAccelerationBackend("auto")).toBe("auto");
    expect(parseHardwareAccelerationBackend("nvenc")).toBe("nvenc");
    expect(parseHardwareAccelerationBackend("cuda")).toBeNull();
    expect(parseHardwareAccelerationBackend(1)).toBeNull();
  });

  it("uses readable backend labels", () => {
    expect(hardwareAccelerationLabel("none")).toBe("CPU");
    expect(hardwareAccelerationLabel("videotoolbox")).toBe("Apple VideoToolbox");
    expect(hardwareAccelerationLabel("nvenc")).toBe("NVIDIA NVENC");
  });
});
