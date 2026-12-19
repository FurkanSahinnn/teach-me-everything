import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

type PageProps = {
  title: string;
  description?: ReactNode;
  /** Right-aligned header controls, e.g. a refresh or "restore defaults" button. */
  actions?: ReactNode;
  children: ReactNode;
};

/** One settings section page: title row plus stacked sections. */
export function SettingsPage({ title, description, actions, children }: PageProps) {
  return (
    <div className="@container/settings min-w-0 pb-12 [overflow-wrap:anywhere]">
      <header className="mb-7 flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-6">
        <div className="min-w-0">
          <h1 className="page-title text-ink">{title}</h1>
          {description ? (
            <p className="mt-2 max-w-[74ch] text-[length:var(--type-base)] leading-relaxed text-ink-3">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className="space-y-8">{children}</div>
    </div>
  );
}

type SectionProps = {
  title?: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
};

export function SettingsSection({ title, description, action, children, id }: SectionProps) {
  return (
    <section id={id} className="space-y-3">
      {title || action ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            {title ? (
              <h2 className="text-[length:var(--type-xl)] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
            ) : null}
            {description ? (
              <p className="mt-0.5 max-w-[68ch] text-[length:var(--type-sm)] leading-5 text-ink-3">{description}</p>
            ) : null}
          </div>
          {action ? <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

type GroupProps = { children: ReactNode; className?: string };

/** Card that stacks rows with hairline dividers. */
export function SettingsGroup({ children, className }: GroupProps) {
  return (
    <div
      className={cn(
        "divide-y divide-rule overflow-hidden rounded-[var(--radius-lg)] border border-rule bg-paper-2",
        className,
      )}
    >
      {children}
    </div>
  );
}

type RowProps = {
  title: ReactNode;
  description?: ReactNode;
  /** Control on the right: switch, select, input, button. */
  control?: ReactNode;
  /** Full-width content under the title row (lists, editors, help). */
  children?: ReactNode;
  /** Associates the title with a form control for accessibility. */
  htmlFor?: string;
};

export function SettingsRow({ title, description, control, children, htmlFor }: RowProps) {
  const titleNode = htmlFor ? (
    <label htmlFor={htmlFor} className="cursor-pointer">
      {title}
    </label>
  ) : (
    title
  );
  return (
    <div className="@container/row px-4 py-[calc(var(--pad-y)+0.5rem)] @2xl/settings:px-5">
      <div className="flex flex-col gap-3 @xl/row:flex-row @xl/row:items-center @xl/row:justify-between @xl/row:gap-5">
        <div className="min-w-0">
          <div className="text-[length:var(--type-base)] font-semibold leading-5 text-ink">{titleNode}</div>
          {description ? (
            <div className="mt-1 max-w-[60ch] text-[length:var(--type-sm)] leading-5 text-ink-3">{description}</div>
          ) : null}
        </div>
        {control ? <div className="flex max-w-full flex-wrap items-center gap-2 @xl/row:max-w-[60%] @xl/row:justify-end">{control}</div> : null}
      </div>
      {children ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}
