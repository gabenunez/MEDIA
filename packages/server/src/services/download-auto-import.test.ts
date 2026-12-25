import { afterEach, describe, expect, it, vi } from "vitest";
import type { AliasService, AutomaticAliasImportResult } from "./aliases.js";
import { DownloadAutoImportService } from "./download-auto-import.js";

const imported: AutomaticAliasImportResult = {
  created: 1,
  failed: [],
  scannedLibraries: [2],
  alreadyAliased: 0,
  incomplete: 0,
};

afterEach(() => {
  vi.useRealTimers();
});

describe("DownloadAutoImportService", () => {
  it("runs an immediate sweep, keeps polling, and reports newly created aliases", async () => {
    vi.useFakeTimers();
    const importCompletedDownloads = vi
      .fn<() => Promise<AutomaticAliasImportResult>>()
      .mockResolvedValueOnce(imported)
      .mockResolvedValue({
        created: 0,
        failed: [],
        scannedLibraries: [],
        alreadyAliased: 1,
        incomplete: 0,
      });
    const onImported = vi.fn();
    const service = new DownloadAutoImportService(
      { importCompletedDownloads } as unknown as AliasService,
      { intervalMs: 1_000, onImported },
    );

    service.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(importCompletedDownloads).toHaveBeenCalledTimes(1);
    expect(onImported).toHaveBeenCalledWith(imported);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(importCompletedDownloads).toHaveBeenCalledTimes(3);
    expect(onImported).toHaveBeenCalledTimes(1);

    service.stop();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(importCompletedDownloads).toHaveBeenCalledTimes(3);
  });
});
