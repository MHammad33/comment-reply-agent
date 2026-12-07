import { connectDb } from "@/lib/db";
import { Post } from "@/models";

export type DemoVideo = { title: string; url: string };

// The video a visitor is sent to comment on: the newest video of the
// connected channel that the app knows about. Null when there is none.
export async function demoVideo(channelId: string | null): Promise<DemoVideo | null> {
  if (!channelId) return null;
  await connectDb();
  const post = await Post.findOne({ platform: "youtube", channelId }, { title: 1, url: 1 }).sort({ createdAt: -1 }).lean();
  return post ? { title: post.title, url: post.url } : null;
}
