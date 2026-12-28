import React from 'react';

export function BrandMark({ size = 'header' }: { size?: 'header' | 'large' | 'sheet' }) {
  const imgClass =
    size === 'large'
      ? 'h-16 w-auto object-contain'
      : size === 'sheet'
        ? 'h-14 w-auto object-contain'
        : 'h-8 w-auto object-contain';
  return (
    <span className="inline-flex items-center justify-center rounded-md bg-white px-2 py-1 shrink-0 border border-black/10">
      <img
        src="/assets/aistudio/image_4063c566.png"
        alt="VVIT University logo"
        className={imgClass}
      />
    </span>
  );
}

export function KindTag({
  kind,
  label,
}: {
  kind: 'actual' | 'estimate' | 'official' | 'synthetic' | 'danger' | 'neutral';
  label?: string;
}) {
  const styles: Record<typeof kind, string> = {
    actual: 'text-gw-actual bg-gw-actual-soft',
    official: 'text-gw-actual bg-gw-actual-soft',
    estimate: 'text-gw-estimate bg-gw-estimate-soft',
    synthetic: 'text-gw-muted bg-gw-surface-2',
    danger: 'text-gw-danger bg-gw-danger-soft',
    neutral: 'text-gw-muted bg-gw-surface-2',
  };
  const text =
    label ??
    (kind === 'actual'
      ? 'Actual'
      : kind === 'official'
        ? 'Official'
        : kind === 'estimate'
          ? 'Estimate'
          : kind === 'synthetic'
            ? 'Synthetic demo'
            : kind === 'danger'
              ? 'Attention'
              : 'Note');
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium whitespace-nowrap shrink-0 ${styles[kind]}`}
    >
      {text}
    </span>
  );
}

export function SectionCard({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-xl border border-gw-border bg-gw-surface p-5 ${className}`}
    >
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between mb-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-gw-text text-balance">
          {title}
        </h1>
        <p className="mt-1 text-sm text-gw-muted max-w-3xl">{description}</p>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-gw-border-strong bg-gw-surface px-6 py-10 text-center">
      <h2 className="text-base font-semibold text-gw-text">{title}</h2>
      <p className="mt-1.5 text-sm text-gw-muted max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}
