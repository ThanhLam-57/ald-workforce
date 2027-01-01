import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  actions,
}: Readonly<{
  title: string;
  description?: string;
  actions?: ReactNode;
}>) {
  return (
    <header className="-mt-1 mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="max-w-3xl">
        <h1 className="text-[1.75rem] font-bold leading-10 tracking-tight">{title}</h1>
        {description ? (
          <p className="mt-1 text-sm leading-6 text-slate-600">{description}</p>
        ) : null}
      </div>
      {actions}
    </header>
  );
}
