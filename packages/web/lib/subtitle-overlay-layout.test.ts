import { describe, expect, it } from "vitest";
import { subtitleCuePlacementStyle } from "./subtitle-overlay-layout";

describe("subtitleCuePlacementStyle", () => {
  it("keeps ordinary cues centered along the bottom", () => {
    expect(subtitleCuePlacementStyle({})).toEqual({
      textAlign: "center",
      bottom: "5.5rem",
      left: "0",
      right: "0",
      width: "100%",
    });
  });

  it("maps top, middle, and positioned ASS cues", () => {
    expect(subtitleCuePlacementStyle({ align: "right", line: "10%" })).toMatchObject({
      top: "10%",
      textAlign: "right",
    });
    expect(subtitleCuePlacementStyle({ align: "center", line: "25%", position: "50%" })).toMatchObject({
      top: "25%",
      left: "50%",
      transform: "translate(-50%, -50%)",
      textAlign: "center",
    });
  });

  it("clamps out-of-range percentages", () => {
    expect(subtitleCuePlacementStyle({ line: "150%", position: "-20%" })).toMatchObject({
      top: "100%",
      left: "0%",
    });
  });
});
