type Variant = "primary" | "secondary" | "ghost";

// Apple-style capsules: filled for the one main action, gray fill for the rest,
// plain tinted text for quiet actions.
const VARIANT: Record<Variant, string> = {
  primary: "bg-accent text-white shadow-sm hover:brightness-110 active:brightness-95",
  secondary: "bg-fill text-foreground hover:bg-zinc-500/20 active:bg-zinc-500/25",
  ghost: "text-accent-text hover:bg-fill",
};

export function Button({ variant = "secondary", className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center sm:min-h-9 justify-center rounded-full px-4 py-1.5 text-[15px] font-medium transition focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent/50 disabled:pointer-events-none disabled:opacity-40 ${VARIANT[variant]} ${className}`}
    />
  );
}
