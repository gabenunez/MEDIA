import { describe, expect, it } from "vitest";
import {
  assertPublicHttpsUrl,
  fetchPublicHttps,
  isPublicIpAddress,
  readResponseBytesLimited,
} from "./safe-external-url.js";

describe("safe external URLs", () => {
  it("rejects private, loopback, link-local, and mapped addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.20",
      "169.254.169.254",
      "100.64.0.1",
      "::1",
      "fc00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "0:0:0:0:0:ffff:7f00:1",
      "::ffff:7f00:1",
      "64:ff9b::7f00:1",
      "2002:7f00:1::1",
      "2001:db8::1",
      "2001:10::1",
      "2001:20::1",
      "fe80::1%eth0",
      "not-an-ip",
    ]) {
      expect(isPublicIpAddress(address), address).toBe(false);
    }
    expect(isPublicIpAddress("8.8.8.8")).toBe(true);
    expect(isPublicIpAddress("2606:4700:4700::1111")).toBe(true);
  });

  it("rejects non-HTTPS and localhost URLs before making a request", async () => {
    await expect(assertPublicHttpsUrl("http://example.com/file.srt")).rejects.toThrow(/Invalid/);
    await expect(assertPublicHttpsUrl("https://localhost/file.srt")).rejects.toThrow(/Invalid/);
    await expect(assertPublicHttpsUrl("https://127.0.0.1/file.srt")).rejects.toThrow(/Invalid/);
    await expect(
      assertPublicHttpsUrl("https://[0:0:0:0:0:ffff:7f00:1]/file.srt"),
    ).rejects.toThrow(/Invalid/);
  });

  it("rejects private download targets and invalid response limits before connecting", async () => {
    await expect(
      fetchPublicHttps("https://[::ffff:127.0.0.1]/file.srt", { maxBytes: 1024 }),
    ).rejects.toThrow(/Invalid/);
    await expect(
      fetchPublicHttps("https://example.com/file.srt", { maxBytes: 0 }),
    ).rejects.toThrow(/size limit/);
  });

  it("caps streamed response bodies", async () => {
    const response = new Response(new Uint8Array(12));
    await expect(readResponseBytesLimited(response, 10)).rejects.toThrow(/size limit/);
    const ok = new Response(new Uint8Array(8));
    expect((await readResponseBytesLimited(ok, 10)).length).toBe(8);
  });
});
