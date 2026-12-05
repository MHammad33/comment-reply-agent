export function Card({ as: Tag = "div", className = "", children, ...rest }: { as?: "div" | "li" | "section"; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag {...rest} className={`rounded-xl border border-border bg-surface p-4 shadow-sm ${className}`}>
      {children}
    </Tag>
  );
}
