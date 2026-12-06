// The product mark: a speech bubble with a reply arrow, on a blue rounded
// square like an Apple app icon. Same drawing as src/app/icon.svg (the favicon).
export function AppIcon({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id="app-icon-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3b9bff" />
          <stop offset="1" stopColor="#0066d6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="7.5" fill="url(#app-icon-bg)" />
      <path d="M9 8.5h14a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-7.2L11 25v-3.5H9a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Z" fill="#fff" />
      <path d="M17.5 12.2 14 15l3.5 2.8M14.3 15h4.2a2.6 2.6 0 0 1 2.6 2.6v.4" fill="none" stroke="#0a84ff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
