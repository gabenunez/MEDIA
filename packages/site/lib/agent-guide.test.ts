import { describe, expect, it } from "vitest";
import { AGENT_GUIDE_URL, AGENT_INSTALL_PROMPT } from "./agent-guide";

describe("AGENT_INSTALL_PROMPT", () => {
  it("points agents to the installation steps in agents.md", () => {
    expect(AGENT_INSTALL_PROMPT).toContain(AGENT_GUIDE_URL);
    expect(AGENT_INSTALL_PROMPT).toContain("Follow the installation steps");
  });
});
