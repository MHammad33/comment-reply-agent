import Link from "next/link";

const LINKS = [
  { href: "/", label: "Review" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/settings", label: "Settings" },
] as const;

export function Nav({ current }: { current: (typeof LINKS)[number]["href"] }) {
  return (
    <nav className="flex gap-4 text-sm">
      {LINKS.map((l) =>
        l.href === current ? (
          <span key={l.href} className="font-medium">
            {l.label}
          </span>
        ) : (
          <Link key={l.href} href={l.href} className="underline">
            {l.label}
          </Link>
        ),
      )}
    </nav>
  );
}
