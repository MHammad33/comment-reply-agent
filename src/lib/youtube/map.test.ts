import { describe, expect, it } from "vitest";
import { MAX_COMMENT_CHARS, mapThread, parseVideoId, videoUrl } from "./map";
import { thread } from "./fixtures";

describe("parseVideoId", () => {
  it.each([
    ["dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&list=PL123", "dQw4w9WgXcQ"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?si=abc", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/live/dQw4w9WgXcQ?feature=share", "dQw4w9WgXcQ"],
  ])("reads %s", (input, id) => expect(parseVideoId(input)).toBe(id));

  it.each([
    "",
    "not a url",
    "dQw4w9WgXc", // 10 chars
    "https://www.youtube.com/channel/UC123",
    "https://vimeo.com/123456",
    "https://evil.example/watch?v=dQw4w9WgXcQ",
  ])("rejects %j", (input) => expect(parseVideoId(input)).toBeNull());

  it("builds the canonical watch URL", () => {
    expect(videoUrl("dQw4w9WgXcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });
});

describe("mapThread", () => {
  it("maps a normal comment", () => {
    const r = mapThread(thread("c1", "  Where can I buy this?  ", { author: "ayesha" }), "UC_owner");
    expect(r).toEqual({
      comment: {
        externalId: "c1",
        authorName: "ayesha",
        text: "Where can I buy this?",
        publishedAt: new Date("2026-12-01T10:00:00Z"),
      },
    });
  });

  it("skips the video owner's own comments", () => {
    expect(mapThread(thread("c2", "Thanks all!", { channel: "UC_owner" }), "UC_owner")).toEqual({ skip: "own_channel" });
  });

  it("skips empty and very long comments", () => {
    expect(mapThread(thread("c3", "   "), "UC_owner")).toEqual({ skip: "empty" });
    expect(mapThread(thread("c4", "a".repeat(MAX_COMMENT_CHARS + 1)), "UC_owner")).toEqual({ skip: "too_long" });
  });

  it("names authors with no display name", () => {
    const r = mapThread(thread("c5", "hi", { author: "  " }), "UC_owner");
    expect("comment" in r && r.comment.authorName).toBe("(unknown)");
  });
});
