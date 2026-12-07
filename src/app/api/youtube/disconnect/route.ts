import { AppError } from "@/lib/errors";
import { handle, isOwnerRequest } from "@/lib/http";
import { disconnectYouTube } from "@/lib/youtube/connection";

// Forget the saved channel and revoke its login at Google. Owner only.
export async function POST() {
  return handle(async () => {
    if (!(await isOwnerRequest())) throw new AppError(403, "Only the channel owner can disconnect YouTube.");
    await disconnectYouTube();
    return { connected: false };
  });
}
