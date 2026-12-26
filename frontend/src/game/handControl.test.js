import { describe, expect, it } from "vitest";
import { getHandLane } from "./handControl.js";

describe("getHandLane", () => {
  it("maps hand positions to left, center, and right lanes", () => {
    expect(getHandLane(0.2)).toBe(0);
    expect(getHandLane(0.5)).toBe(1);
    expect(getHandLane(0.8)).toBe(2);
  });

  it("keeps both lane thresholds in the center lane", () => {
    expect(getHandLane(0.38)).toBe(1);
    expect(getHandLane(0.62)).toBe(1);
  });
});
