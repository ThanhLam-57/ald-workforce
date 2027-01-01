import { Button } from "@ald/ui";
import type { ReactNode } from "react";

import type { PayslipDay } from "./payslip-mobile-view";

export type PayslipLine = Readonly<{
  key: string;
  label: string;
  value: string;
  subtract: boolean;
  note?: string;
}>;

function Row({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-slate-600">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-slate-950">{children}</dd>
    </div>
  );
}

/** Phiếu lương chỉ xem cho điện thoại: số thực nhận trước, rồi từng khoản và từng ngày. */
export function PayslipMobile({
  baseSalary,
  busy,
  days,
  lines,
  onExportPdf,
  onPrint,
  totalIncome,
}: Readonly<{
  baseSalary: string;
  busy: boolean;
  days: readonly PayslipDay[];
  lines: readonly PayslipLine[];
  onExportPdf: () => void;
  onPrint: () => void;
  totalIncome: string;
}>) {
  return (
    <div className="mt-5 md:hidden" data-testid="payslip-mobile">
      <p className="text-slate-500">Thực nhận</p>
      <p className="text-[2.5rem] font-bold leading-tight tracking-tight text-brand-700">
        {totalIncome}
      </p>

      <dl className="mt-4 border-t-2 border-brand-700">
        {lines.map((line) => (
          <div className="flex justify-between gap-3 border-b border-slate-200 py-3" key={line.key}>
            <dt>
              {line.label}
              {line.note ? <span className="block text-sm text-slate-500">{line.note}</span> : null}
            </dt>
            <dd
              className={`whitespace-nowrap font-semibold ${line.subtract ? "text-rose-700" : ""}`}
            >
              {line.subtract ? "−" : ""}
              {line.value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-slate-500">Lương cơ bản dùng để tính: {baseSalary}</p>

      <details className="mt-5 border-y border-slate-200">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between font-semibold text-brand-700">
          Xem từng ngày
          <span className="text-sm font-normal text-slate-500">{days.length} ngày</span>
        </summary>
        {days.length === 0 ? (
          <p className="pb-4 text-sm text-slate-500">Kỳ này chưa có ngày nào có dữ liệu.</p>
        ) : (
          <ul>
            {days.map((day) => (
              <li className="border-t border-slate-200 py-3 text-sm" key={day.businessDate}>
                <p className="font-semibold">{day.title}</p>
                <dl className="mt-1.5 grid gap-1">
                  {day.fields.map((field) => (
                    <Row key={field.label} label={field.label}>
                      <span
                        className={`[overflow-wrap:anywhere] ${
                          field.tone === "penalty" ? "text-rose-700" : ""
                        }`}
                      >
                        {field.value}
                      </span>
                    </Row>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
      </details>

      <div className="sticky bottom-0 -mx-4 mt-5 grid grid-cols-2 gap-2.5 border-t border-slate-200 bg-white px-4 py-3">
        <Button disabled={busy} onClick={onPrint} type="button" variant="secondary">
          In phiếu
        </Button>
        <Button disabled={busy} onClick={onExportPdf} type="button">
          Tạo file PDF
        </Button>
      </div>
    </div>
  );
}
