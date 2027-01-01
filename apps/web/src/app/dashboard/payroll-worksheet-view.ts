import type { PayrollPeriodDto, PayrollWorksheetValues } from "@ald/contracts";

import { isIntegerInputValue } from "./integer-input-value";

type SentState = Pick<PayrollPeriodDto, "revision" | "status">;

export function isPayrollSent(period: Pick<PayrollPeriodDto, "status">): boolean {
  return period.status === "LOCKED" || period.status === "PUBLISHED";
}

/** Bản sửa của kỳ đã gửi: nhân viên vẫn thấy bản cũ cho tới khi GM gửi lại. */
export function isUnsentRevision(period: SentState): boolean {
  return period.revision > 1 && !isPayrollSent(period);
}

/** Tên nhân viên cần kiểm tra lại trước khi gửi phiếu. */
export function payslipSendWarnings(
  entries: readonly Readonly<{
    staff: Readonly<{ fullName: string; staffCode: string }>;
    baseSalary: string;
    totalIncome: string;
  }>[],
): Readonly<{ zeroSalary: readonly string[]; nonPositiveIncome: readonly string[] }> {
  const label = (entry: (typeof entries)[number]) =>
    `${entry.staff.fullName} (${entry.staff.staffCode})`;
  return {
    zeroSalary: entries.filter((entry) => BigInt(entry.baseSalary) === 0n).map(label),
    nonPositiveIncome: entries.filter((entry) => BigInt(entry.totalIncome) <= 0n).map(label),
  };
}

const dayAmountLabels = {
  revenueAmount: "Doanh số",
  rewardThresholdAmount: "Mốc xu",
  dailyRevenueBonus: "Tiền thưởng",
  penalties: "Tiền phạt",
} as const;

/** Trả về thông báo cho ô tiền/xu đầu tiên chưa hợp lệ, hoặc null khi có thể lưu. */
export function worksheetAmountError(values: PayrollWorksheetValues): string | null {
  const invalid = (value: string | null | undefined, signed = false) =>
    value !== null && value !== undefined && !isIntegerInputValue(value, signed);
  for (const day of values.days) {
    for (const field of Object.keys(dayAmountLabels) as (keyof typeof dayAmountLabels)[]) {
      if (invalid(day[field])) {
        const [year, month, date] = day.businessDate.split("-");
        return `${dayAmountLabels[field]} ngày ${date}/${month}/${year} phải là số nguyên, ví dụ 1.500.000.`;
      }
    }
  }
  if (invalid(values.baseSalaryAmount)) return "Lương cơ bản phải là số nguyên, ví dụ 5.000.000.";
  if (invalid(values.previousMonthCoins)) {
    return "Tổng xu tháng trước phải là số nguyên, ví dụ 1.500.000.";
  }
  for (const [field, value] of Object.entries(values.components)) {
    if (invalid(value, field === "otherBonus")) {
      return "Các khoản thu nhập/khấu trừ phải là số nguyên, ví dụ 1.500.000.";
    }
  }
  return null;
}

type BonusFields = Pick<
  PayrollPeriodDto["entries"][number],
  | "dailyRevenueBonus"
  | "monthlyRevenueBonus"
  | "attendanceBonus"
  | "achievementBonus"
  | "levelBonus"
  | "overtimePay"
  | "otherBonus"
>;

/** Cột "Thưởng" của danh sách gồm mọi khoản cộng ngoài lương theo công. */
export function entryBonusTotal(entry: BonusFields): bigint {
  return [
    entry.dailyRevenueBonus,
    entry.monthlyRevenueBonus,
    entry.attendanceBonus,
    entry.achievementBonus,
    entry.levelBonus,
    entry.overtimePay,
    entry.otherBonus,
  ].reduce((total, value) => total + BigInt(value), 0n);
}

export function payrollListTotals(
  entries: readonly (BonusFields &
    Readonly<{ proratedSalary: string; currentMonthCoins?: string | null | undefined }>)[],
): Readonly<{ bonus: bigint; coins: bigint; proratedSalary: bigint }> {
  return {
    bonus: entries.reduce((total, entry) => total + entryBonusTotal(entry), 0n),
    coins: entries.reduce((total, entry) => total + BigInt(entry.currentMonthCoins ?? "0"), 0n),
    proratedSalary: entries.reduce((total, entry) => total + BigInt(entry.proratedSalary), 0n),
  };
}
