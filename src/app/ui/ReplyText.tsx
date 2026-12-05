// Draft placeholders show as a chip. In approved replies, our own short links
// are clickable. Draft text comes from the model, which reads commenter text,
// so other URLs (or any URL in a draft) stay plain text.
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function ReplyText({ text, linkBase, clickable }: { text: string; linkBase: string; clickable: boolean }) {
  const parts = new RegExp(`(\\{\\{link\\}\\}|${escapeRe(linkBase)}/r/[A-Za-z0-9]{8}(?![A-Za-z0-9]))`);
  return (
    <>
      {text.split(parts).map((part, i) => {
        if (part === "{{link}}") {
          return (
            <span key={i} className="rounded bg-zinc-500/15 px-1.5 py-0.5 text-xs" title="Becomes a tracked link on approval">
              [tracked link]
            </span>
          );
        }
        if (i % 2 === 1 && clickable) {
          return (
            <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="font-medium text-sky-700 underline underline-offset-2 dark:text-sky-300">
              {part}
            </a>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}
