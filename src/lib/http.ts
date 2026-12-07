import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import type { z } from "zod";
import { AppError, badRequest } from "@/lib/errors";
import { errInfo, logger } from "@/lib/log";
import { OWNER_COOKIE, assertCanDecide, isOwnerToken } from "@/lib/owner";
import {
  VISITOR_COOKIE,
  openVisitorSettings,
  resolveLlmConfig,
  type VisitorSettings,
} from "@/lib/ai/config";

// Turns AppError into its status code. Anything else is a 500 with no details.
export async function handle(fn: () => Promise<unknown>): Promise<NextResponse> {
  try {
    const data = await fn();
    return NextResponse.json(data ?? { ok: true });
  } catch (err) {
    if (err instanceof AppError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    logger.error({ event: "api.unhandled", err: errInfo(err) }, "Unhandled API error");
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export async function readJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw badRequest("Body must be JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw badRequest(parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  }
  return parsed.data;
}

export async function readVisitorSettings(): Promise<VisitorSettings | null> {
  const store = await cookies();
  return openVisitorSettings(store.get(VISITOR_COOKIE)?.value);
}

// LLM config for this request: the visitor's cookie first, then server env.
export async function llmConfigForRequest() {
  return resolveLlmConfig(await readVisitorSettings());
}

// Whether this browser is signed in as the channel owner (src/lib/owner.ts).
export async function isOwnerRequest(): Promise<boolean> {
  return isOwnerToken((await cookies()).get(OWNER_COOKIE)?.value);
}

// Every route that decides or posts a reply calls this first.
export async function assertRequestCanDecide(replyId: string): Promise<void> {
  await assertCanDecide(replyId, await isOwnerRequest());
}
