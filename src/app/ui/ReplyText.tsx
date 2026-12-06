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
            <span key={i} className="rounded-md bg-accent/12 px-1.5 py-0.5 text-[13px] font-medium text-accent-text" title="Becomes a tracked link on approval">
              [tracked link]
            </span>
          );
        }
        if (i % 2 === 1 && clickable) {
          return (
            <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-text hover:underline">
              {part}
            </a>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}
