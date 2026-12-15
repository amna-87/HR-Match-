import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Breadcrumbs, type Crumb } from "@/components/breadcrumbs";
import { LogoBackdrop } from "@/components/logo";

/**
 * Page title block used across the app: breadcrumb trail, icon tile, eyebrow,
 * title, description and actions, on a soft brand-tinted band with the Vouch
 * arches in the corner.
 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
  crumbs,
  icon: Icon,
  jsonLd = false,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  crumbs?: Crumb[];
  icon?: LucideIcon;
  jsonLd?: boolean;
}) {
  return (
    <header
      className={cn(
        "hero-glow border-border bg-card relative isolate overflow-hidden rounded-3xl border px-5 py-6 shadow-(--shadow-card) sm:px-8 sm:py-8",
        className,
      )}
    >
      <LogoBackdrop className="absolute top-[-35%] right-[-6%] -z-10 hidden h-[210%] [mask-image:radial-gradient(closest-side,black_35%,transparent_90%)] md:block" />
      {crumbs && <Breadcrumbs items={crumbs} jsonLd={jsonLd} className="mb-4 sm:mb-5" />}
      <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          {Icon && (
            <span className="bg-brand-gradient hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-(--shadow-lift) sm:flex">
              <Icon className="h-6 w-6" aria-hidden />
            </span>
          )}
          <div className="min-w-0 space-y-1.5">
            {eyebrow && <p className="text-primary text-sm font-semibold">{eyebrow}</p>}
            <h1 className="text-[1.875rem] font-bold tracking-tight text-balance lg:text-[2.5rem]">{title}</h1>
            {description && <div className="text-muted-foreground max-w-2xl text-pretty">{description}</div>}
          </div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
