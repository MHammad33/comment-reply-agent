import { connectDb } from "@/lib/db";
import { ProviderError } from "./errors";
import { UsageCounter } from "@/models";

export function dailyCap(): number {
  const n = Number(process.env.LLM_DAILY_CAP);
  return Number.isInteger(n) && n >= 0 ? n : 200;
}

const today = () => new Date().toISOString().slice(0, 10);

// Atomically reserves one server-key call for today. Throws 429 when the cap is hit.
// Reserve-then-check (one $inc) avoids two requests both passing a separate read.
export async function reserveServerKeyCall(): Promise<void> {
  await connectDb();
  const cap = dailyCap();
  const day = today();
  const counter = await UsageCounter.findOneAndUpdate(
    { day },
    { $inc: { serverKeyCalls: 1 } },
    { upsert: true, returnDocument: "after" },
  );
  if (counter && counter.serverKeyCalls > cap) {
    await UsageCounter.updateOne({ day }, { $inc: { serverKeyCalls: -1 } });
    throw dailyCapReached(cap);
  }
}

// The counter is per UTC day, so the cap lifts at the next UTC midnight.
export function msUntilNextUtcDay(now = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return next - now.getTime();
}

export function dailyCapReached(cap: number, now = new Date()): ProviderError {
  return new ProviderError(
    "daily_cap",
    `The shared key reached its daily limit of ${cap} calls. Add your own key in Settings to keep going.`,
    msUntilNextUtcDay(now),
  );
}

export async function serverKeyCallsToday(): Promise<number> {
  await connectDb();
  const counter = await UsageCounter.findOne({ day: today() }).lean();
  return counter?.serverKeyCalls ?? 0;
}
