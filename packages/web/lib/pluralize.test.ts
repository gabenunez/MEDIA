import { describe, expect, it } from "vitest";
import { countLabel, itemCountLabel, titleCountLabel } from "./pluralize";

describe("countLabel", () => {
  it("uses singular and plural labels", () => {
    expect(titleCountLabel(0)).toBe("0 titles");
    expect(titleCountLabel(1)).toBe("1 title");
    expect(titleCountLabel(2)).toBe("2 titles");
    expect(itemCountLabel(1)).toBe("1 item");
    expect(itemCountLabel(3)).toBe("3 items");
    expect(countLabel(1, "new title", "new titles")).toBe("1 new title");
    expect(countLabel(2, "new title", "new titles")).toBe("2 new titles");
  });

  it("normalizes invalid and negative values safely", () => {
    expect(countLabel(-2, "folder")).toBe("0 folders");
    expect(countLabel(Number.NaN, "folder")).toBe("0 folders");
    expect(countLabel(1.9, "folder")).toBe("1 folder");
  });
});
