import { handle, llmConfigForRequest } from "@/lib/http";
import { triageComment } from "@/lib/ai/llm";
import { PROVIDERS } from "@/lib/ai/providers";

// One tiny real call with the caller's current settings.
export async function POST() {
  return handle(async () => {
    const config = await llmConfigForRequest();
    const result = await triageComment(config, {
      brandName: "Test",
      voice: "Short and friendly.",
      signOff: "",
      postTitle: "Connection test",
      authorName: "tester",
      commentText: "Do you ship to Canada?",
    });
    return {
      ok: true,
      provider: PROVIDERS[config.provider].name,
      model: config.model,
      keySource: config.keySource,
      latencyMs: result.latencyMs,
      label: result.triage.label,
    };
  });
}
