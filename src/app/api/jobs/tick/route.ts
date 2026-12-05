import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { runTick } from "@/lib/jobs/tick";
import { JOB_SECRET_HEADER, isJobAuthorized } from "@/lib/drafting/jobAuth";

// The background loop: import watched YouTube videos when due, post approved
// replies, draft new comments. Called by Cloud Scheduler every minute (wired
// with the deploy), so the product works with nobody on the page.
// Needs the x-job-secret header to match JOB_SECRET; no secret set means no access.
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!isJobAuthorized(req.headers.get(JOB_SECRET_HEADER))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Stops starting new work after 50 s, inside the 60 s limit above.
  return handle(() => runTick());
}
