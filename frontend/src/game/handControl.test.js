import { describe, expect, it, vi } from "vitest";
import { getHandLane, sendHandFrame } from "./handControl.js";

describe("hand control", () => {
  it("maps hand positions to left, center, and right lanes", () => {
    expect(getHandLane(0.2)).toBe(0);
    expect(getHandLane(0.5)).toBe(1);
    expect(getHandLane(0.8)).toBe(2);
  });

  it("keeps both lane thresholds in the center lane", () => {
    expect(getHandLane(0.38)).toBe(1);
    expect(getHandLane(0.62)).toBe(1);
  });

  it("posts JPEG frames and returns hand positions for their own session", async () => {
    const frame = new Blob(["jpeg-data"], { type: "image/jpeg" });
    const sessionId = "60da1db5-48cc-44ba-88f5-47423e0ac639";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ detected: true, x: 0.75, session_id: sessionId }),
        { status: 200 }
      )
    );

    const result = await sendHandFrame(
      "https://api.example.com",
      sessionId,
      frame,
      fetchMock
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/hand-position",
      {
        method: "POST",
        headers: {
          "Content-Type": "image/jpeg",
          "X-Session-ID": sessionId,
        },
        body: frame,
      }
    );
    expect(result).toEqual({
      detected: true,
      x: 0.75,
      session_id: sessionId,
    });
  });

  it("rejects a response belonging to a different player session", async () => {
    const sessionId = "60da1db5-48cc-44ba-88f5-47423e0ac639";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          detected: true,
          x: 0.75,
          session_id: "a2b7e466-b045-4861-968e-8af0eb925567",
        }),
        { status: 200 }
      )
    );

    await expect(
      sendHandFrame(
        "https://api.example.com",
        sessionId,
        new Blob(["jpeg-data"]),
        fetchMock
      )
    ).rejects.toThrow("did not match this player session");
  });
});
