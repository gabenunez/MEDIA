import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import vm from "node:vm";
import { expect, it, vi } from "vitest";

it("leaves live scan, update, and background job status to the network, even with a public prefix", () => {
  const events = new Map<string, (event: unknown) => void>();
  const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/sw.js"), "utf8");
  vm.runInNewContext(source, {
    URL,
    caches: { open: async () => ({ match: async () => undefined, put: async () => {} }) },
    fetch: async () => new Response(null, { status: 204 }),
    self: {
      location: new URL("https://media.example/media-app/sw.js"),
      addEventListener: (name: string, listener: (event: unknown) => void) => events.set(name, listener),
    },
  });
  for (const url of [
    "/media-app/api/settings",
    "/media-app/api/status",
    "/media-app/api/media/42?slim=1",
    "/media-app/api/media/42/logo",
    "/media-app/api/updates/check?force=1",
    "/media-app/api/updates/progress",
    "/media-app/api/background-jobs",
  ]) {
    const respondWith = vi.fn();
    events.get("fetch")!({
      request: { url: `https://media.example${url}`, method: "GET", headers: new Headers() },
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
  }
});
