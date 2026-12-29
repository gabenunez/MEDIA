import { describe, expect, it } from "vitest";
import { AGENT_GUIDE_URL } from "@/lib/agent-guide";
import { GET } from "./route";

describe("agents.md route", () => {
  it("serves plain markdown with the installation workflow", async () => {
    const response = GET();

    expect(response.headers.get("content-type")).toBe("text/markdown; charset=utf-8");

    const body = await response.text();
    expect(body).toContain(AGENT_GUIDE_URL);
    expect(body).toContain("http://127.0.0.1:1818/api/health");
    expect(body).toContain("Ask before system-level or destructive changes");
    expect(body).toContain("Option A: Docker Compose (preferred)");
    expect(body).toContain("curl -fsS http://127.0.0.1:1818/api/health");
  });
});
