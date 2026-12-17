import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer, Nav } from "@/components/site/Chrome";
import { PAGES, findPage, pageMarkdown } from "@/lib/docs";
import { render } from "@/lib/markdown";

// Docs are rendered at build time from content/docs/*.md and content/reference.json.
export const dynamicParams = false;

export function generateStaticParams() {
  return PAGES.map((p) => ({ slug: p.slug ? p.slug.split("/") : [] }));
}

type Props = { params: Promise<{ slug?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findPage(((await params).slug ?? []).join("/"));
  return page ? { title: page.slug ? `${page.title} · Docs` : "Docs", description: page.summary } : {};
}

export default async function DocPage({ params }: Props) {
  const slug = ((await params).slug ?? []).join("/");
  const page = findPage(slug);
  if (!page) notFound();
  const { html, headings } = render(pageMarkdown(page));
  const toc = headings.filter((h) => h.level === 2);
  const sections = [...new Set(PAGES.map((p) => p.section))];
  const i = PAGES.indexOf(page), prev = PAGES[i - 1], next = PAGES[i + 1];
  return (
    <>
      <Nav current="/docs" />
      <div className="wrap docs">
        <aside className="docs-nav" aria-label="Docs">
          {sections.map((s) => (
            <div key={s}>
              <span className="label">{s}</span>
              <ul>
                {PAGES.filter((p) => p.section === s).map((p) => (
                  <li key={p.slug}><a href={`/docs${p.slug ? `/${p.slug}` : ""}`} aria-current={p === page ? "page" : undefined}>{p.title}</a></li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <span className="label">For agents</span>
            <ul><li><a href="/getting-started-ai.md">getting-started-ai.md</a></li><li><a href="/upgrade.md">upgrade.md</a></li><li><a href="/llms.txt">llms.txt</a></li><li><a href="/llms-full.txt">llms-full.txt</a></li><li><a href="/docs/reference.json">reference.json</a></li></ul>
          </div>
        </aside>
        <article className="prose" dangerouslySetInnerHTML={{ __html: html }} />
        {toc.length > 2 && (
          <nav className="docs-toc" aria-label="On this page">
            <span className="label">On this page</span>
            <ul>{toc.map((h) => <li key={h.id}><a href={`#${h.id}`}>{h.text.replace(/`/g, "")}</a></li>)}</ul>
          </nav>
        )}
      </div>
      <div className="wrap docs-pager">
        {prev ? <a href={`/docs${prev.slug ? `/${prev.slug}` : ""}`}><span className="label">Previous</span>{prev.title}</a> : <span />}
        {next ? <a href={`/docs/${next.slug}`} style={{ textAlign: "right" }}><span className="label">Next</span>{next.title}</a> : <span />}
      </div>
      <Footer />
    </>
  );
}
