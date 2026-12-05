import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { draftPending } from "@/lib/drafting/queue";
import { JOB_SECRET_HEADER, isJobAuthorized } from "@/lib/drafting/jobAuth";

// Drafts due comments. Called by a scheduler (Cloud Scheduler every minute,
// wired with the deploy) so retries happen with nobody on the page.
// Needs the x-job-secret header to match JOB_SECRET; no secret set means no access.
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isJobAuthorized(req.headers.get(JOB_SECRET_HEADER))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Stops claiming after 50 s, inside the 60 s limit above.
  return handle(() => draftPending({ maxMs: 50_000 }));
}
