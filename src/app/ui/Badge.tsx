import type { Label } from "@/models";
import { LABEL_DISPLAY, type LabelTone } from "@/lib/labels";

export type BadgeTone = LabelTone | "blue" | "amber" | "red" | "green";

// Tinted capsules with no outline, like iOS tags. "outline" stays outlined for quiet states.
const TONE: Record<BadgeTone, string> = {
  emerald: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  rose: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
  sky: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  zinc: "bg-fill text-muted",
  outline: "bg-transparent text-muted ring-1 ring-inset ring-border",
  blue: "bg-blue-500/12 text-blue-700 dark:text-blue-300",
  amber: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  red: "bg-red-500/12 text-red-700 dark:text-red-300",
  green: "bg-green-500/12 text-green-700 dark:text-green-300",
};

export function Badge({ tone = "zinc", children, title }: { tone?: BadgeTone; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONE[tone]}`}>
      {children}
    </span>
  );
}

export function LabelBadge({ label }: { label: Label }) {
  const { name, tone } = LABEL_DISPLAY[label];
  return <Badge tone={tone}>{name}</Badge>;
}
