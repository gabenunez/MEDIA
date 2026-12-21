import { afterEach, describe, expect, it } from "vitest";
import {
  fitTvEpisodeList,
  keepTvEpisodeListAligned,
  revealNextTvEpisode,
} from "./tv-episode-list";

function setBox(
  element: Element,
  width: number,
  height: number,
  top = 0,
) {
  element.getBoundingClientRect = () => new DOMRect(0, top, width, height);
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    value: height,
  });
}

function mountList(count = 30, nextIndex = 12) {
  document.body.innerHTML = `<div data-tv-media-split style="display:grid">
    <section data-tv-media-episodes style="padding-bottom:54px">
      <header class="tv-media-episode-header"></header>
      <div class="tv-media-episode-list">
        ${Array.from({ length: count }, (_, index) => `
          <div data-tv-episode-row ${index === nextIndex ? "data-tv-episode-next" : ""}>
            <button data-tv-item data-tv-episode-play>Episode ${index + 1}</button>
          </div>`).join("")}
      </div>
    </section>
  </div>`;

  const section = document.querySelector<HTMLElement>("[data-tv-media-episodes]")!;
  const header = section.querySelector<HTMLElement>(".tv-media-episode-header")!;
  const list = section.querySelector<HTMLElement>(".tv-media-episode-list")!;
  list.style.paddingTop = "3px";
  list.style.paddingBottom = "3px";
  list.style.rowGap = "8px";
  setBox(section, 1000, 600);
  setBox(header, 1000, 100);
  for (const row of list.querySelectorAll("[data-tv-episode-row]")) {
    setBox(row, 1000, 78);
  }
  return { list, rows: [...list.querySelectorAll<HTMLElement>("[data-tv-episode-row]")] };
}

afterEach(() => document.body.replaceChildren());

describe("TV episode list layout", () => {
  it("fits a whole number of rows and removes unused viewport space", () => {
    const { list } = mountList();
    const layout = fitTvEpisodeList(list);

    expect(layout).toEqual({ visibleRows: 5, stride: 89 });
    expect(list.style.flex).toBe("0 0 auto");
    expect(list.style.height).toBe("443px");
    expect(list.style.getPropertyValue("--tv-episode-row-height")).toBe("81px");
  });

  it("does not reserve empty row slots for a short season", () => {
    const { list } = mountList(3, 0);
    const layout = fitTvEpisodeList(list);

    expect(layout).toEqual({ visibleRows: 3, stride: 86 });
    expect(list.style.height).toBe("256px");
    expect(list.style.getPropertyValue("--tv-episode-row-height")).toBe("");
  });

  it("positions the next episode on a whole-row boundary", () => {
    const { list } = mountList(30, 12);
    const layout = fitTvEpisodeList(list)!;

    expect(revealNextTvEpisode(list, layout)).toBe(true);
    expect(list.scrollTop).toBe(12 * 89);
  });

  it("keeps an already-visible next episode at the top", () => {
    const { list } = mountList(30, 3);
    const layout = fitTvEpisodeList(list)!;

    revealNextTvEpisode(list, layout);
    expect(list.scrollTop).toBe(0);
  });

  it("clamps a late next episode to the final whole-row window", () => {
    const { list } = mountList(30, 28);
    const layout = fitTvEpisodeList(list)!;

    revealNextTvEpisode(list, layout);
    expect(list.scrollTop).toBe((30 - 5) * 89);
  });

  it("keeps a deep focused row visible on a whole-row boundary after resize", () => {
    const { list, rows } = mountList(30, 3);
    const layout = fitTvEpisodeList(list)!;
    list.scrollTop = 0;
    rows[12].querySelector<HTMLElement>("[data-tv-item]")!.focus();

    keepTvEpisodeListAligned(list, layout);
    expect(list.scrollTop).toBe(8 * 89);
  });
});
