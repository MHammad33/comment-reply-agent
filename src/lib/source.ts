import type { Platform } from "@/models";

// Where comments come from, as the Inbox and Report tabs show it. Real
// YouTube comments and the sandbox demo are never mixed on one screen, so a
// real comment never looks like seed data.
export const SOURCES = ["youtube", "sandbox"] as const;
export type Source = (typeof SOURCES)[number];

export const SOURCE_PLATFORM: Record<Source, Platform> = { youtube: "youtube", sandbox: "fake" };
export const SOURCE_NAME: Record<Source, string> = { youtube: "YouTube", sandbox: "Sandbox" };

// ?source= wins. Without it: YouTube once a channel is connected, else the sandbox.
export function pickSource(param: unknown, youtubeConnected: boolean): Source {
  if (typeof param === "string" && (SOURCES as readonly string[]).includes(param)) return param as Source;
  return youtubeConnected ? "youtube" : "sandbox";
}
