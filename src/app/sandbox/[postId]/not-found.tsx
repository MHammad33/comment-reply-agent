import Link from "next/link";

export default function SandboxPostNotFound() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-16 text-center">
      <h1 className="text-xl font-semibold">This sandbox post does not exist</h1>
      <p className="mt-2 text-sm text-muted">It may have been removed when the demo data was reset.</p>
      <Link href="/sandbox" className="mt-4 inline-block underline underline-offset-2">
        Go to the sandbox
      </Link>
    </main>
  );
}
