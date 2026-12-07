import { describe, expect, it } from "vitest";
import { demoVideo } from "@/lib/demoVideo";
import type { Types } from "mongoose";
import { Post } from "@/models";
import { seedBrandAndPost, setupTestDb } from "./db";

setupTestDb();

const video = (brandId: Types.ObjectId, id: string, channelId: string | null, createdAt: Date) =>
  Post.create({
    brandId,
    platform: "youtube",
    externalId: id,
    title: `Video ${id}`,
    url: `https://www.youtube.com/watch?v=${id}`,
    channelId,
    createdAt,
  });

describe("demoVideo", () => {
  it("is the newest video on the connected channel", async () => {
    const { brand } = await seedBrandAndPost();
    await video(brand._id, "older", "UC_owner", new Date("2026-12-01"));
    await video(brand._id, "newer", "UC_owner", new Date("2026-12-05"));
    await video(brand._id, "other", "UC_someone_else", new Date("2026-12-06"));
    expect(await demoVideo("UC_owner")).toEqual({ title: "Video newer", url: "https://www.youtube.com/watch?v=newer" });
  });

  it("is null with no channel or no video", async () => {
    await seedBrandAndPost();
    expect(await demoVideo(null)).toBeNull();
    expect(await demoVideo("UC_owner")).toBeNull();
  });
});
