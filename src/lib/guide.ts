// The "Try it" guide visitors see on the inbox (src/app/ui/VisitorGuide.tsx).
// Closing it sets this cookie, so it stays closed on the next visit with no
// flash on load. Client safe: no database imports here.
export const GUIDE_COOKIE = "guide";
export const GUIDE_HIDDEN = "hidden";

export type DemoVideo = { title: string; url: string };
