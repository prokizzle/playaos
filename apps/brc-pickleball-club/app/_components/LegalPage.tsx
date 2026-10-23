import Link from "next/link";
import ReactMarkdown from "react-markdown";
import { SectionEyebrow } from "./ui";

interface LegalPageProps {
  eyebrow: string;
  title: string;
  lastUpdated: string;
  markdown: string;
}

export function LegalPage({
  eyebrow,
  title,
  lastUpdated,
  markdown,
}: LegalPageProps) {
  // Strip the first H1 and the **Updated at ...** line from the markdown — we
  // render them via the page header instead so each legal page has the same
  // PageIntro shape as /investment.
  const body = markdown
    .replace(/^# .+\n/, "")
    .replace(/^\n*\*\*Updated at .+\*\*\n/m, "")
    .trimStart();

  return (
    <>
      <section className="border-b border-court/10 py-16 sm:py-20">
        <div className="mx-auto max-w-4xl px-5 sm:px-8">
          <p className="mb-3 text-sm text-dust">
            <Link
              href="/"
              className="hover:text-court transition-colors duration-200"
            >
              ← Back to camp
            </Link>
          </p>
          <SectionEyebrow>{eyebrow}</SectionEyebrow>
          <h1 className="mt-3 font-display text-4xl leading-tight text-court-dark sm:text-5xl">
            {title}
          </h1>
          <p className="mt-3 text-xs font-medium uppercase tracking-wider text-dust">
            Updated {lastUpdated}
          </p>
        </div>
      </section>

      <section className="py-12 sm:py-16">
        <div className="mx-auto max-w-3xl px-5 sm:px-8">
          <ReactMarkdown
            components={{
              h2: ({ children }) => (
                <h2 className="mt-12 font-display text-2xl text-court-dark first:mt-0">
                  {children}
                </h2>
              ),
              h3: ({ children }) => (
                <h3 className="mt-8 font-display text-base uppercase tracking-wide text-court-dark">
                  {children}
                </h3>
              ),
              p: ({ children }) => (
                <p className="mt-4 text-base leading-relaxed text-court-dark/85">
                  {children}
                </p>
              ),
              ul: ({ children }) => (
                <ul className="mt-4 list-disc space-y-2 pl-5 text-court-dark/85">
                  {children}
                </ul>
              ),
              li: ({ children }) => (
                <li className="leading-relaxed">{children}</li>
              ),
              strong: ({ children }) => (
                <strong className="font-semibold text-court-dark">
                  {children}
                </strong>
              ),
              em: ({ children }) => <em className="italic">{children}</em>,
              a: ({ href, children }) => (
                <a
                  href={href}
                  className="text-court underline-offset-2 hover:underline"
                >
                  {children}
                </a>
              ),
              blockquote: ({ children }) => (
                <blockquote className="mt-6 border-l-2 border-court/30 pl-4 italic text-court-dark/85">
                  {children}
                </blockquote>
              ),
            }}
          >
            {body}
          </ReactMarkdown>

          <p className="mt-16 border-t border-court/10 pt-6 text-sm text-dust">
            <Link
              href="/"
              className="hover:text-court transition-colors duration-200"
            >
              ← Back to camp
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
