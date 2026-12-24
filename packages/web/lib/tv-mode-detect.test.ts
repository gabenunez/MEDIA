import { describe, expect, it } from "vitest";
import {
  TV_CRITICAL_CSS,
  TV_MODE_BOOTSTRAP_SCRIPT,
  TV_MODE_KEY,
  WEB_CLIENT_HTML_CLASS,
  initTvMode,
  shouldUseTv4KAssets,
} from "./tv-mode-detect";

it("strips the TV flag without destroying the router's initial history entry", () => {
  const originalUrl = window.location.href;
  const originalState = window.history.state;
  const originalMode = sessionStorage.getItem(TV_MODE_KEY);
  const routerState = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ["", {}] } };
  try {
    window.history.replaceState(routerState, "", "/media-app/?tv=1&other=value#anchor");
    const length = window.history.length;

    expect(initTvMode()).toBe(true);
    expect(window.history.state).toEqual(routerState);
    expect(window.history.length).toBe(length);
    expect(window.location.pathname + window.location.search + window.location.hash)
      .toBe("/media-app/?other=value#anchor");
  } finally {
    window.history.replaceState(originalState, "", originalUrl);
    if (originalMode == null) sessionStorage.removeItem(TV_MODE_KEY);
    else sessionStorage.setItem(TV_MODE_KEY, originalMode);
  }
});

describe("TV 4K asset detection", () => {
  it("treats a 1920 CSS WebView with high DPR as 4K for artwork, not layout", () => {
    expect(shouldUseTv4KAssets(1920, 1920, 2)).toBe(true);
    expect(shouldUseTv4KAssets(3840, 1920, 1)).toBe(true);
    expect(shouldUseTv4KAssets(1920, 1920, 1)).toBe(false);
  });
});

describe("shared solid background guard", () => {
  it("keeps both TV and web on the solid background during bootstrap", () => {
    expect(TV_CRITICAL_CSS).toContain("body{background-image:none!important}");
    expect(TV_CRITICAL_CSS).not.toContain("--web-body-grid");
  });

  it("marks confirmed non-TV clients without giving them a separate shell state", () => {
    expect(TV_MODE_BOOTSTRAP_SCRIPT).toContain(`h.classList.add(w)`);
    expect(TV_MODE_BOOTSTRAP_SCRIPT).toContain(`h.classList.remove(w)`);
    expect(TV_MODE_BOOTSTRAP_SCRIPT).toContain(
      JSON.stringify(WEB_CLIENT_HTML_CLASS),
    );
  });
});
