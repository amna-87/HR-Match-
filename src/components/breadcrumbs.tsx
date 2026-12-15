import Link from "next/link";
import { ChevronRight, Home } from "lucide-react";
import { cn } from "@/lib/utils";

export type Crumb = { label: string; href?: string };

/**
 * One breadcrumb trail for the whole site. The first item is where this part of
 * the site starts (Home, or the person's dashboard) and shows a house icon; the
 * last item is the current page. On phones only the parent and the current page
 * show, so the trail never wraps or scrolls. Public pages can also pass
 * `jsonLd` to describe the trail to search engines.
 */
export function Breadcrumbs({
  items,
  className,
  jsonLd = false,
  tone = "default",
}: {
  items: Crumb[];
  className?: string;
  jsonLd?: boolean;
  tone?: "default" | "onDark";
}) {
  if (items.length < 2) return null;
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const last = items.length - 1;
  const dark = tone === "onDark";
  return (
    <nav aria-label="Breadcrumb" className={cn("min-w-0 text-sm", className)}>
      <ol className="flex min-w-0 items-center gap-1">
        {items.map((c, i) => {
          const isLast = i === last;
          const isParent = i === last - 1;
          return (
            <li
              key={`${c.label}-${i}`}
              className={cn(
                "flex min-w-0 items-center gap-1",
                // phones: only the parent and the current page
                !isLast && !isParent && "hidden sm:flex",
                isLast ? "min-w-0 flex-1 sm:flex-initial" : "shrink-0",
              )}
            >
              {i > 0 && (
                <ChevronRight
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    dark ? "text-white/50" : "text-muted-foreground/60",
                    isParent && "hidden sm:block",
                  )}
                  aria-hidden
                />
              )}
              {isLast || !c.href ? (
                <span
                  aria-current={isLast ? "page" : undefined}
                  className={cn(
                    "truncate font-medium",
                    dark ? "text-white" : "text-foreground",
                    isLast && "max-w-[60vw] sm:max-w-xs",
                  )}
                >
                  {c.label}
                </span>
              ) : (
                <Link
                  href={c.href}
                  prefetch={false}
                  className={cn(
                    "inline-flex max-w-[11rem] items-center gap-1.5 truncate rounded-md px-1 py-0.5 transition-colors",
                    dark
                      ? "text-violet-100 hover:bg-white/10 hover:text-white"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {isParent && <ChevronRight className="h-3.5 w-3.5 shrink-0 rotate-180 sm:hidden" aria-hidden />}
                  {i === 0 && <Home className="hidden h-3.5 w-3.5 shrink-0 sm:block" aria-hidden />}
                  <span className="truncate">{c.label}</span>
                </Link>
              )}
            </li>
          );
        })}
      </ol>
      {jsonLd && appUrl && (
        <script
          type="application/ld+json"
          // static, server-built data (labels are escaped by JSON.stringify; "<" is escaped below)
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: items.map((c, i) => ({
                "@type": "ListItem",
                position: i + 1,
                name: c.label,
                ...(c.href ? { item: `${appUrl}${c.href}` } : {}),
              })),
            }).replace(/</g, "\\u003c"),
          }}
        />
      )}
    </nav>
  );
}
