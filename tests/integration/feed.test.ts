import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/comments/stream/route";
import { changesSince } from "@/lib/feed";
import { createComment, listComments } from "@/lib/comments";
import { Comment } from "@/models";
import { seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

async function insertAt(postId: unknown, name: string, at: Date) {
  // Raw insert so updatedAt is exactly what the test says (as a slow writer would stamp it).
  const res = await Comment.collection.insertOne({
    postId, platform: "fake", externalId: name, authorName: name, text: "t", status: "new", label: null,
    publishedAt: at, lastError: null, attempts: 0, createdAt: at, updatedAt: at,
  });
  return String(res.insertedId);
}

describe("changesSince", () => {
  it("returns changes oldest first, including a write stamped before an earlier-seen one", async () => {
    const { post } = await seedBrandAndPost();
    const t = Date.now();
    const a = await insertAt(post._id, "A", new Date(t));
    const b = await insertAt(post._id, "B", new Date(t - 2000)); // stamped earlier, written later
    const changes = await changesSince(new Date(t - 5000));
    expect(changes.map((c) => c.id)).toEqual([b, a]);
  });

  it("pages through bursts larger than one page", async () => {
    const { post } = await seedBrandAndPost();
    const at = new Date();
    await Comment.collection.insertMany(
      Array.from({ length: 120 }, (_, i) => ({
        postId: post._id, platform: "fake", externalId: `burst-${i}`, authorName: "x", text: "t", status: "new",
        label: null, publishedAt: at, lastError: null, attempts: 0, createdAt: at, updatedAt: at, // same millisecond
      })),
    );
    const changes = await changesSince(new Date(at.getTime() - 1));
    expect(changes).toHaveLength(120);
    expect(new Set(changes.map((c) => c.id)).size).toBe(120);
  });
});

describe("GET /api/comments/stream", () => {
  it("sends ready, then replays a change after Last-Event-ID, each once", async () => {
    const { post } = await seedBrandAndPost();
    const since = new Date(Date.now() - 60_000);
    const id = await insertAt(post._id, "missed", new Date(Date.now() - 30_000));

    const abort = new AbortController();
    const res = await GET(
      new Request("http://localhost:3000/api/comments/stream", {
        headers: { "last-event-id": since.toISOString() },
        signal: abort.signal,
      }),
    );
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const reader = res.body!.getReader();
    let text = "";
    while (!text.includes(`"id":"${id}"`)) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    abort.abort();
    await reader.cancel().catch(() => {});

    expect(text).toMatch(/^retry: 3000\nid: .+\nevent: ready/);
    expect(text.match(new RegExp(`"id":"${id}"`, "g"))).toHaveLength(1);
  });
});

describe("comments", () => {
  it("creates a test comment as new, platform fake", async () => {
    const { post } = await seedBrandAndPost();
    const { id } = await createComment({ postId: String(post._id), authorName: "ana", text: "Is it in stock?" });
    expect(await Comment.findById(id).lean()).toMatchObject({ platform: "fake", status: "new", label: null, authorName: "ana" });
    const list = await listComments();
    expect(list[0]).toMatchObject({ id, postTitle: "Meet the S2 grinder", reply: null });
  });

  it("404s for an unknown or malformed post id", async () => {
    await seedBrandAndPost();
    await expect(createComment({ postId: "6b115f4661ca9790941d0000", authorName: "a", text: "b" })).rejects.toMatchObject({ status: 404 });
    await expect(createComment({ postId: "nope", authorName: "a", text: "b" })).rejects.toMatchObject({ status: 404 });
  });
});
