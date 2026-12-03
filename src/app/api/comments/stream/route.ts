import { LOOKBACK_MS, changesSince, startCursor } from "@/lib/feed";
import { errInfo, logger } from "@/lib/log";

// Server-Sent Events: tells open review pages which comments changed.
// Polls MongoDB instead of using change streams, so it works on a single-node
// local Mongo, on Atlas and across several Cloud Run instances (see D-009).
const POLL_MS = 2_000;
const HEARTBEAT_MS = 15_000;
// End before Cloud Run's 5 minute request timeout. The browser reconnects
// on its own and resumes from Last-Event-ID.
const MAX_LIFETIME_MS = 4 * 60_000;

export async function GET(req: Request) {
  let cursor = startCursor(req.headers.get("last-event-id"));
  const encoder = new TextEncoder();
  const signal = req.signal;
  // Changes already sent inside the lookback window: "id@updatedAt" -> updatedAt ms.
  const sent = new Map<string, number>();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const sleep = (ms: number) =>
        new Promise<void>((resolve) => {
          const t = setTimeout(resolve, ms);
          signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
        });

      // Reconnect after 3 s if the connection drops. The first event id lets a
      // reconnect resume from the moment this stream opened.
      send(`retry: 3000\nid: ${cursor.toISOString()}\nevent: ready\ndata: {}\n\n`);

      const startedAt = Date.now();
      let lastWrite = Date.now();
      try {
        while (!signal.aborted && Date.now() - startedAt < MAX_LIFETIME_MS) {
          const changes = await changesSince(new Date(cursor.getTime() - LOOKBACK_MS));
          for (const c of changes) {
            const at = c.updatedAt.getTime();
            const key = `${c.id}@${at}`;
            if (sent.has(key)) continue;
            sent.set(key, at);
            if (at > cursor.getTime()) cursor = c.updatedAt;
            send(
              `id: ${cursor.toISOString()}\nevent: comment\ndata: ${JSON.stringify({ id: c.id, status: c.status, label: c.label })}\n\n`,
            );
            lastWrite = Date.now();
          }
          // Forget changes that fell out of the lookback window.
          const floor = cursor.getTime() - LOOKBACK_MS;
          for (const [key, at] of sent) if (at < floor) sent.delete(key);

          if (Date.now() - lastWrite >= HEARTBEAT_MS) {
            send(": ping\n\n");
            lastWrite = Date.now();
          }
          await sleep(POLL_MS);
        }
      } catch (err) {
        if (!signal.aborted) {
          logger.error({ event: "stream.error", err: errInfo(err) }, "Comment stream failed");
          // Not "error": that name would clash with EventSource's own error event.
          send(`event: server-error\ndata: ${JSON.stringify({ error: "Could not read updates" })}\n\n`);
        }
      }
      try {
        controller.close();
      } catch {
        // Already closed because the browser went away.
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // Stops nginx-style proxies from buffering the stream.
      "X-Accel-Buffering": "no",
    },
  });
}
