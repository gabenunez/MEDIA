import type {
  AliasService,
  AutomaticAliasImportResult,
} from "./aliases.js";

export const DOWNLOAD_AUTO_IMPORT_INTERVAL_MS = 3_000;

interface DownloadAutoImportOptions {
  intervalMs?: number;
  onImported?: (result: AutomaticAliasImportResult) => void;
  onError?: (error: unknown) => void;
}

/**
 * Periodically promotes finished downloads into their movie or TV library.
 * Running without a browser connected matters: a transfer can finish while
 * nobody is polling the status endpoint, and it should still become playable.
 */
export class DownloadAutoImportService {
  private readonly intervalMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private generation = 0;
  private running = false;

  constructor(
    private readonly aliases: AliasService,
    private readonly options: DownloadAutoImportOptions = {},
  ) {
    this.intervalMs = options.intervalMs ?? DOWNLOAD_AUTO_IMPORT_INTERVAL_MS;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const generation = ++this.generation;
    void this.loop(generation);
  }

  stop(): void {
    this.started = false;
    this.generation += 1;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async loop(generation: number): Promise<void> {
    await this.runOnce();
    if (!this.started || generation !== this.generation) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.started && generation === this.generation) {
        void this.loop(generation);
      }
    }, this.intervalMs);
    this.timer.unref?.();
  }

  async runOnce(): Promise<AutomaticAliasImportResult | null> {
    if (this.running) return null;
    this.running = true;
    try {
      const result = await this.aliases.importCompletedDownloads();
      if (result.created > 0 || result.failed.length > 0) {
        this.options.onImported?.(result);
      }
      return result;
    } catch (err) {
      this.options.onError?.(err);
      return null;
    } finally {
      this.running = false;
    }
  }
}
