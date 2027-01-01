import type { PayrollStatus } from "@ald/contracts";
import type { ReactNode } from "react";

/** Khung chung của Mẫu 1: tên trang, bộ lọc và nút nằm cùng một vùng đầu trang. */
export function PageToolbar({
  actions,
  children,
  title,
}: Readonly<{ actions?: ReactNode; children?: ReactNode; title: string }>) {
  return (
    <div className="-mt-1 flex flex-wrap items-end gap-x-4 gap-y-3">
      <div className="flex w-full flex-wrap items-center justify-between gap-3">
        <h1 className="text-[1.75rem] font-bold leading-10 tracking-tight">{title}</h1>
        {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

export function FilterField({
  children,
  className = "basis-40 md:max-w-60",
  label,
}: Readonly<{ children: ReactNode; className?: string; label: string }>) {
  return (
    <label
      className={`grid min-w-0 flex-1 gap-1 text-[0.8125rem] text-slate-500 [&>input]:h-11 [&>input]:w-full [&>input]:text-[0.9375rem] [&>input]:text-slate-900 [&>select]:h-11 [&>select]:w-full [&>select]:text-[0.9375rem] [&>select]:text-slate-900 ${className}`}
    >
      {label}
      {children}
    </label>
  );
}

export type Stat = Readonly<{
  hint?: string;
  label: string;
  tone?: "danger" | "default";
  value: string;
}>;

/** Dải số liệu phẳng, thay cho nhiều thẻ rời. */
export function StatStrip({
  className = "mt-5",
  items,
}: Readonly<{ className?: string; items: readonly Stat[] }>) {
  return (
    <dl
      className={`grid grid-cols-2 gap-x-6 border-y border-slate-200 sm:flex sm:flex-wrap sm:gap-x-10 ${className}`}
    >
      {items.map((item) => (
        <div className="flex min-w-0 flex-col py-3 sm:min-w-28 sm:flex-1" key={item.label}>
          <dt className="text-sm text-slate-500">{item.label}</dt>
          <dd
            className={`mt-0.5 text-xl font-bold ${item.tone === "danger" ? "text-rose-700" : "text-slate-900"}`}
          >
            {item.value}
          </dd>
          {item.hint ? <dd className="text-xs text-slate-500">{item.hint}</dd> : null}
        </div>
      ))}
    </dl>
  );
}

export function EmptyNote({ children }: Readonly<{ children: ReactNode }>) {
  return <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">{children}</p>;
}

export function ErrorNote({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div
      className="mt-4 break-words rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 [overflow-wrap:anywhere]"
      role="alert"
    >
      {children}
    </div>
  );
}

const payrollStatusLabels: Readonly<Record<PayrollStatus, string>> = {
  DRAFT: "Đang làm",
  CALCULATED: "Đã lưu",
  REVIEWED: "Đã lưu",
  LOCKED: "Đã gửi",
  PUBLISHED: "Đã gửi",
};

export function payrollStatusLabel(status: PayrollStatus | null): string {
  return status ? payrollStatusLabels[status] : "Chưa tạo";
}

export function displayDate(value: string | null): string {
  if (!value) return "–";
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function displayMonth(value: string): string {
  return `${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

/** Thanh lưu dính đáy màn hình; đổi sang nền vàng khi còn thay đổi chưa lưu. */
export function SaveBar({
  children,
  dirty,
  status,
}: Readonly<{ children: ReactNode; dirty: boolean; status: string }>) {
  return (
    <div
      className={`sticky bottom-0 z-30 -mx-4 mt-6 flex flex-wrap items-end justify-between gap-x-5 gap-y-3 border-y px-4 py-3 sm:-mx-7 sm:px-7 ${
        dirty ? "border-[#d9b93f] bg-[#fff3c9]" : "border-slate-200 bg-white"
      }`}
    >
      <p aria-live="polite" className="self-center text-sm font-medium">
        {status}
      </p>
      <div className="flex flex-wrap items-end gap-2.5 max-sm:w-full">{children}</div>
    </div>
  );
}

export type TabOption<T extends string> = Readonly<{ id: T; label: string }>;

export function TabBar<T extends string>({
  active,
  label,
  onChange,
  options,
}: Readonly<{
  active: T;
  label: string;
  onChange: (id: T) => void;
  options: readonly TabOption<T>[];
}>) {
  return (
    <div
      aria-label={label}
      className="mt-3 flex gap-x-6 overflow-x-auto border-b border-slate-200"
      role="group"
    >
      {options.map((option) => (
        <button
          aria-pressed={active === option.id}
          className={`-mb-px min-h-11 shrink-0 whitespace-nowrap border-b-[3px] text-[0.9375rem] ${
            active === option.id
              ? "border-brand-600 font-semibold text-brand-700"
              : "border-transparent text-slate-700 hover:text-brand-700"
          }`}
          key={option.id}
          onClick={() => onChange(option.id)}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
