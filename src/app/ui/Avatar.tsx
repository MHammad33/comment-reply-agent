const COLORS = [
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
  "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200",
  "bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-200",
];

// The first letter of the name, on a colour picked from the name, so the same
// person always gets the same colour.
export function Avatar({ name, size = "md", className = "" }: { name: string; size?: "sm" | "md"; className?: string }) {
  const clean = name.replace(/^@/, "").trim();
  const initial = (clean[0] ?? "?").toUpperCase();
  let hash = 0;
  for (const ch of clean) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${size === "sm" ? "h-6 w-6 text-xs" : "h-8 w-8 text-sm"} ${COLORS[hash % COLORS.length]} ${className}`}>
      {initial}
    </span>
  );
}
