export const HARDWARE_ACCELERATION_BACKENDS = [
  "auto",
  "none",
  "videotoolbox",
  "vaapi",
  "qsv",
  "nvenc",
  "amf",
] as const;

export type HardwareAccelerationBackend = typeof HARDWARE_ACCELERATION_BACKENDS[number];
export type ResolvedHardwareAccelerationBackend = Exclude<HardwareAccelerationBackend, "auto">;

export const HARDWARE_ACCELERATION_OPTIONS: ReadonlyArray<{
  value: HardwareAccelerationBackend;
  label: string;
}> = [
  { value: "auto", label: "Auto (recommended)" },
  { value: "none", label: "CPU only" },
  { value: "videotoolbox", label: "Apple VideoToolbox" },
  { value: "vaapi", label: "Intel / AMD VAAPI" },
  { value: "qsv", label: "Intel Quick Sync" },
  { value: "nvenc", label: "NVIDIA NVENC" },
  { value: "amf", label: "AMD AMF" },
];

export function parseHardwareAccelerationBackend(
  value: unknown,
): HardwareAccelerationBackend | null {
  return typeof value === "string" &&
    (HARDWARE_ACCELERATION_BACKENDS as readonly string[]).includes(value)
    ? value as HardwareAccelerationBackend
    : null;
}

export function hardwareAccelerationLabel(
  backend: ResolvedHardwareAccelerationBackend,
): string {
  if (backend === "videotoolbox") return "Apple VideoToolbox";
  if (backend === "vaapi") return "VAAPI";
  if (backend === "qsv") return "Intel Quick Sync";
  if (backend === "nvenc") return "NVIDIA NVENC";
  if (backend === "amf") return "AMD AMF";
  return "CPU";
}
