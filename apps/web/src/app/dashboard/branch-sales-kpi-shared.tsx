"use client";

import type { ReactNode } from "react";

import { FilterField } from "./page-ui";

export type RevenueUnit = "VND" | "THOUSAND_VND" | "COIN";

const inputClassName =
  "min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-200 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500";

export { inputClassName };

type ApiEnvelope = Readonly<{
  data?: unknown;
  error?: Readonly<{ message?: unknown; code?: unknown }>;
}>;

export class KpiApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "KpiApiError";
    this.status = status;
  }
}

function isApiEnvelope(value: unknown): value is ApiEnvelope {
  return typeof value === "object" && value !== null;
}

export async function kpiApi<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set("content-type", "application/json");
  const response = await fetch(path, {
    cache: "no-store",
    ...init,
    headers,
  });
  const contentType = response.headers.get("content-type") ?? "";
  const payload: unknown = contentType.includes("application/json") ? await response.json() : null;
  const envelope = isApiEnvelope(payload) ? payload : {};
  if (!response.ok || envelope.data === undefined) {
    const message =
      typeof envelope.error?.message === "string"
        ? envelope.error.message
        : "Không thể xử lý dữ liệu KPI cơ sở.";
    throw new KpiApiError(message, response.status);
  }
  return envelope.data as T;
}

export function currentBusinessMonth(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value ?? "2026";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

export function MonthPicker({
  value,
  onChange,
  disabled = false,
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}>) {
  const [selectedYear = "2026", selectedMonth = "01"] = value.split("-");
  const currentYear = Number(currentBusinessMonth().slice(0, 4));
  const selectedYearNumber = Number(selectedYear);
  const years = Array.from(
    new Set([
      ...Array.from({ length: 9 }, (_, index) => currentYear - 4 + index),
      selectedYearNumber,
    ]),
  ).sort((left, right) => right - left);

  return (
    <>
      <FilterField className="basis-32 md:max-w-40" label="Tháng">
        <select
          disabled={disabled}
          value={selectedMonth}
          onChange={(event) => onChange(`${selectedYear}-${event.target.value}`)}
        >
          {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0")).map(
            (month) => (
              <option key={month} value={month}>
                Tháng {Number(month)}
              </option>
            ),
          )}
        </select>
      </FilterField>
      <FilterField className="basis-28 md:max-w-32" label="Năm">
        <select
          disabled={disabled}
          value={selectedYear}
          onChange={(event) => onChange(`${event.target.value}-${selectedMonth}`)}
        >
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      </FilterField>
    </>
  );
}

export function formatRevenue(value: string | null, unit: RevenueUnit): string {
  if (value === null) return "–";
  const formatted = new Intl.NumberFormat("vi-VN").format(BigInt(value));
  const suffix = unit === "VND" ? "₫" : unit === "THOUSAND_VND" ? "nghìn ₫" : "xu";
  return `${formatted} ${suffix}`;
}

export function formatBasisPoints(value: string | number | null): string {
  if (value === null) return "–";
  const basisPoints = typeof value === "number" ? BigInt(value) : BigInt(value);
  const sign = basisPoints < 0n ? "-" : "";
  const absolute = basisPoints < 0n ? -basisPoints : basisPoints;
  const whole = absolute / 100n;
  const fraction = String(absolute % 100n)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return `${sign}${whole}${fraction ? `,${fraction}` : ""}%`;
}

export function formatMonth(value: string): string {
  const [year, month] = value.split("-");
  return month && year ? `Tháng ${Number(month)}/${year}` : value;
}

/** Số nhập sai (ví dụ "1.5") được coi là chưa nhập, không tự đoán thành số tiền khác. */
export function amountOrEmpty(value: string): string {
  return /^\d+$/.test(value) ? value : "";
}

export function ErrorNotice({ message }: Readonly<{ message: string }>) {
  return (
    <div
      className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 [overflow-wrap:anywhere]"
      role="alert"
    >
      {message}
    </div>
  );
}

export function EmptyNotice({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="rounded-lg bg-slate-50 p-4 text-[0.9375rem] leading-6 text-slate-600">
      {children}
    </div>
  );
}

export function LoadingNotice({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div aria-live="polite" className="text-[0.9375rem] text-slate-600">
      {children}
    </div>
  );
}

export function StatusBadge({
  tone = "slate",
  children,
}: Readonly<{
  tone?: "slate" | "sky" | "emerald" | "amber" | "rose";
  children: ReactNode;
}>) {
  const tones = {
    slate: "bg-slate-100 text-slate-700",
    sky: "bg-slate-100 text-slate-700",
    emerald: "bg-brand-100 text-brand-800",
    amber: "bg-amber-100 text-amber-900",
    rose: "bg-rose-100 text-rose-800",
  } as const;
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-[0.8125rem] font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
