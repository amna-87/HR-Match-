import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/**
 * Readable static page (About, How matching works, For recruiters): header with
 * breadcrumbs, an "On this page" list on wide screens, numbered section cards.
 */
export function InfoPage({
  eyebrow,
  title,
  intro,
  sections,
  cta,
  crumb,
  icon,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  sections: { id?: string; heading: string; body: React.ReactNode }[];
  cta?: { href: string; label: string }[];
  crumb?: string;
  icon?: LucideIcon;
}) {
  const list = sections.map((s) => ({ ...s, anchor: s.id ?? slug(s.heading) }));
  return (
    <article className="space-y-8">
      <PageHeader
        crumbs={[{ label: "Home", href: "/" }, { label: crumb ?? eyebrow }]}
        jsonLd
        icon={icon}
        eyebrow={eyebrow}
        title={title}
        description={<p className="text-lg">{intro}</p>}
        actions={
          cta && (
            <>
              {cta.map((c, i) => (
                <Link key={c.href} href={c.href} className={buttonClasses(i === 0 ? "default" : "outline", "lg")}>
                  {c.label}
                </Link>
              ))}
            </>
          )
        }
      />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[220px_1fr]">
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-24 space-y-2">
            <p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">On this page</p>
            <ol className="border-border space-y-1 border-l text-sm">
              {list.map((s) => (
                <li key={s.anchor}>
                  <a
                    href={`#${s.anchor}`}
                    className="text-muted-foreground hover:border-primary hover:text-foreground -ml-px block border-l-2 border-transparent py-1 pl-3 transition-colors"
                  >
                    {s.heading.replace(/^\d+\.\s*/, "")}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </nav>
        <div className="min-w-0 space-y-4">
          {list.map((s, i) => (
            <section
              key={s.heading}
              id={s.anchor}
              className="border-border bg-card scroll-mt-24 rounded-2xl border p-5 shadow-(--shadow-card) sm:p-7"
            >
              <div className="flex items-start gap-4">
                <span className="bg-primary-soft text-primary-soft-foreground font-display flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0 flex-1 space-y-3">
                  <h2 className="text-xl font-semibold tracking-tight lg:text-2xl">
                    {s.heading.replace(/^\d+\.\s*/, "")}
                  </h2>
                  <div className="text-muted-foreground space-y-3 leading-relaxed">{s.body}</div>
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>
    </article>
  );
}
