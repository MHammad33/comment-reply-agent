// A white rounded panel on the grouped background, Apple's inset-grouped look:
// no hard border, a hairline ring and a soft shadow.
export const CARD = "rounded-2xl bg-surface shadow-[0_1px_3px_rgb(0_0_0/0.06)] ring-1 ring-black/[0.04] dark:shadow-none dark:ring-white/[0.06]";

export function Card({ as: Tag = "div", className = "", children, ...rest }: { as?: "div" | "li" | "section"; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag {...rest} className={`${CARD} p-5 ${className}`}>
      {children}
    </Tag>
  );
}
