import { describe, expect, it } from "vitest";

import {
  entryBonusTotal,
  isUnsentRevision,
  payrollListTotals,
  payslipSendWarnings,
  worksheetAmountError,
} from "./payroll-worksheet-view";

describe("payroll worksheet view", () => {
  it.each([
    [1, "CALCULATED", false],
    [2, "DRAFT", true],
    [2, "CALCULATED", true],
    [2, "PUBLISHED", false],
  ] as const)(
    "revision %i ở trạng thái %s → bản sửa chưa gửi: %s",
    (revision, status, expected) => {
      expect(isUnsentRevision({ revision, status })).toBe(expected);
    },
  );

  it("nêu tên người có lương cơ bản 0 hoặc thực nhận không dương", () => {
    const entry = (staffCode: string, baseSalary: string, totalIncome: string) => ({
      staff: { fullName: "An", staffCode },
      baseSalary,
      totalIncome,
    });
    expect(
      payslipSendWarnings([entry("A", "0", "150000"), entry("B", "1", "-5"), entry("C", "1", "1")]),
    ).toEqual({ zeroSalary: ["An (A)"], nonPositiveIncome: ["An (B)"] });
  });

  it("chỉ đúng ô tiền sai và cho phép thưởng khác âm", () => {
    expect(worksheetAmountError({ days: [], components: { otherBonus: "-5000" } })).toBeNull();
    expect(worksheetAmountError({ days: [], components: { advance: "-5000" } })).not.toBeNull();
    expect(
      worksheetAmountError({
        days: [{ businessDate: "2027-01-02", revenueAmount: "1.5" }],
        components: {},
      }),
    ).toContain("Doanh số ngày 02/01/2027");
  });
});

describe("tổng của danh sách lương", () => {
  const entry = {
    proratedSalary: "6730769",
    dailyRevenueBonus: "1400000",
    monthlyRevenueBonus: "1",
    attendanceBonus: "300000",
    achievementBonus: "20",
    levelBonus: "300",
    overtimePay: "259615",
    otherBonus: "-50000",
    currentMonthCoins: "26440000",
  };

  it("cộng mọi khoản thưởng, kể cả khoản khác bị âm", () => {
    expect(entryBonusTotal(entry)).toBe(1_909_936n);
  });

  it("bỏ qua doanh số trống và không mất chính xác với số lớn", () => {
    expect(
      payrollListTotals([
        { ...entry, currentMonthCoins: "9007199254740993" },
        { ...entry, currentMonthCoins: null },
        { ...entry, currentMonthCoins: undefined },
      ]),
    ).toEqual({ bonus: 5_729_808n, coins: 9_007_199_254_740_993n, proratedSalary: 20_192_307n });
  });
});
