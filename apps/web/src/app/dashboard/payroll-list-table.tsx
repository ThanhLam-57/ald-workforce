import type { PayrollPeriodDto } from "@ald/contracts";

import { entryBonusTotal, payrollListTotals } from "./payroll-worksheet-view";

type Entry = PayrollPeriodDto["entries"][number];

function Amount({
  value,
  tone = "",
  unit = " ₫",
}: Readonly<{ value: string | bigint; tone?: string; unit?: string }>) {
  const amount = BigInt(value);
  if (amount === 0n) return <span className="text-slate-400">0{unit}</span>;
  return (
    <span className={tone}>
      {new Intl.NumberFormat("vi-VN").format(amount)}
      {unit}
    </span>
  );
}

/** Bảng lương cả cơ sở: mỗi nhân viên một dòng, bấm để mở phiếu. */
export function PayrollListTable({
  entries,
  machineCode,
  onSelect,
  period,
}: Readonly<{
  entries: readonly Entry[];
  machineCode: (staff: Entry["staff"]) => string;
  onSelect: (staffId: string) => void;
  period: PayrollPeriodDto;
}>) {
  const totals = payrollListTotals(period.entries);
  return (
    <div className="isolate max-h-[calc(100dvh-17rem)] min-h-56 overflow-auto max-md:max-h-none">
      <table className="attendance-table attendance-table-roomy min-w-[1120px] text-sm">
        <thead>
          <tr>
            <th className="left-0 !z-30 text-left">Nhân viên</th>
            <th className="text-left">Mã máy</th>
            <th className="text-right">Lương cơ bản</th>
            <th className="text-right">Ngày làm</th>
            <th className="text-right">Công</th>
            <th className="text-right">Doanh số (xu)</th>
            <th className="text-right">Lương theo công</th>
            <th className="text-right">Thưởng</th>
            <th className="text-right">Phạt</th>
            <th className="text-right">Tạm ứng</th>
            <th className="text-right">Thực nhận</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr
              className="group cursor-pointer"
              key={entry.id}
              onClick={() => onSelect(entry.staff.id)}
            >
              <th className="sticky left-0 z-10 bg-white text-left font-normal group-hover:bg-brand-50">
                <button
                  className="rounded text-left font-semibold text-brand-700 underline-offset-4 group-hover:underline"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(entry.staff.id);
                  }}
                  type="button"
                >
                  {entry.staff.fullName}
                </button>
                <span className="block text-xs text-slate-500">{entry.staff.staffCode}</span>
              </th>
              <td className="max-w-44 group-hover:bg-brand-50">{machineCode(entry.staff)}</td>
              <td className="text-right group-hover:bg-brand-50">
                {BigInt(entry.baseSalary) === 0n ? (
                  <span
                    className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900"
                    title="Chưa có lương cơ bản"
                  >
                    0 ₫
                  </span>
                ) : (
                  <Amount value={entry.baseSalary} />
                )}
              </td>
              <td className="text-right group-hover:bg-brand-50">{entry.workedDayCount}</td>
              <td className="text-right group-hover:bg-brand-50">
                {Number(entry.workUnits).toLocaleString("vi-VN")}
              </td>
              <td className="text-right group-hover:bg-brand-50">
                {entry.currentMonthCoins === undefined || entry.currentMonthCoins === null ? (
                  <span className="text-slate-400">–</span>
                ) : (
                  <Amount unit="" value={entry.currentMonthCoins} />
                )}
              </td>
              <td className="text-right group-hover:bg-brand-50">
                <Amount value={entry.proratedSalary} />
              </td>
              <td className="text-right group-hover:bg-brand-50">
                <Amount tone="font-semibold text-brand-700" value={entryBonusTotal(entry)} />
              </td>
              <td className="text-right group-hover:bg-brand-50">
                <Amount tone="font-semibold text-rose-700" value={entry.penalties} />
              </td>
              <td className="text-right group-hover:bg-brand-50">
                <Amount value={entry.advance} />
              </td>
              <td className="text-right text-[0.9375rem] font-semibold group-hover:bg-brand-50">
                <Amount value={entry.totalIncome} />
              </td>
            </tr>
          ))}
          {entries.length === 0 ? (
            <tr>
              <td className="text-slate-500" colSpan={11}>
                {period.entries.length === 0
                  ? "Cơ sở này chưa có nhân viên trong kỳ lương."
                  : "Không có nhân viên khớp với nội dung tìm."}
              </td>
            </tr>
          ) : null}
        </tbody>
        <tfoot>
          <tr>
            <th className="left-0 !z-30 text-left" scope="row">
              Cả cơ sở
            </th>
            <td colSpan={3} />
            <td />
            <td className="text-right">
              <Amount unit="" value={totals.coins} />
            </td>
            <td className="text-right">
              <Amount value={totals.proratedSalary} />
            </td>
            <td className="text-right text-brand-700">
              <Amount value={totals.bonus} />
            </td>
            <td className="text-right text-rose-700">
              <Amount value={period.totals.penalties} />
            </td>
            <td className="text-right">
              <Amount value={period.totals.advance} />
            </td>
            <td className="text-right">
              <Amount value={period.totals.totalIncome} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
