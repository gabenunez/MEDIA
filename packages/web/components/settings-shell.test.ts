import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { KeyRound } from "lucide-react";
import { beforeEach, expect, it, vi } from "vitest";
import { SettingsSection } from "./settings-shell";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

beforeEach(() => {
  document.body.innerHTML = "";
});

it("keeps controls and help text hidden until a collapsible section is expanded", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(createElement(
      SettingsSection,
      {
        icon: KeyRound,
        title: "API keys",
        description: "Connect optional services.",
        collapsible: true,
        defaultOpen: false,
        status: "2 of 4 configured",
        children: createElement("button", { type: "button", "aria-label": "Save test key" }, "Save"),
      },
    ));
  });

  const toggle = container.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  const content = document.getElementById(toggle.getAttribute("aria-controls")!)!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(toggle.textContent).toContain("API keys");
  expect(toggle.textContent).toContain("2 of 4 configured");
  expect(content.hidden).toBe(true);
  expect(container.textContent).not.toContain("Connect optional services.");

  await act(async () => toggle.click());

  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(content.hidden).toBe(false);
  expect(container.textContent).toContain("Connect optional services.");
  expect(container.querySelector('[aria-label="Save test key"]')).toBeTruthy();

  await act(async () => toggle.click());

  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(content.hidden).toBe(true);

  await act(async () => root.unmount());
});

it("keeps non-collapsible sections open with their status visible", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(createElement(
      SettingsSection,
      {
        icon: KeyRound,
        title: "API keys",
        description: "Connect optional services.",
        status: "2 of 4 configured",
        statusTone: "positive",
        children: createElement("button", { type: "button", "aria-label": "Save test key" }, "Save"),
      },
    ));
  });

  expect(container.querySelector("button[aria-expanded]")).toBeNull();
  expect(container.textContent).toContain("2 of 4 configured");
  expect(container.textContent).toContain("Connect optional services.");
  expect(container.querySelector('[aria-label="Save test key"]')).toBeTruthy();

  await act(async () => root.unmount());
});
