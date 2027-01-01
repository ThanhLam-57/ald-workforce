import { describe, expect, it } from "vitest";

import { payslipDays, shiftMonth, type PayslipDayInput } from "./payslip-mobile-view";

const format = {
  coins: (value: string) => `${value} xu`,
  duration: (minutes: number) => `${minutes}p`,
  money: (value: string) => `${value} ₫`,
};
const empty: PayslipDayInput = {
  businessDate: "2027-01-01",
  title: "Thứ 6",
  checkInTime: null,
  checkOutTime: null,
  actualLiveMinutes: 0,
  overtimeMinutes: 0,
  workUnits: "0",
  revenueAmount: "0",
  dailyRevenueBonus: "0",
  violationCategory: null,
  violationDetail: null,
  penalties: "0",
  note: null,
};

describe("payslipDays", () => {
  it("bỏ ngày không có dữ liệu", () => {
    expect(payslipDays([empty], format)).toEqual([]);
  });

  it("giữ ngày chỉ có phạt hoặc ghi chú", () => {
    const days = payslipDays(
      [
        { ...empty, penalties: "50000", violationDetail: "Đi muộn" },
        { ...empty, businessDate: "2027-01-02", note: "Nghỉ phép" },
      ],
      format,
    );
    expect(days[0]?.fields).toEqual([
      { label: "Lỗi", value: "Đi muộn" },
      { label: "Phạt", value: "−50000 ₫", tone: "penalty" },
    ]);
    expect(days[1]?.fields).toEqual([{ label: "Ghi chú", value: "Nghỉ phép" }]);
  });

  it("không có dòng doanh số khi server đã ẩn, và giữ công lẻ", () => {
    const [day] = payslipDays(
      [{ ...empty, checkInTime: "09:00", workUnits: "0.5", revenueAmount: undefined }],
      format,
    );
    expect(day?.fields).toEqual([
      { label: "Giờ vào – ra", value: "09:00 – —" },
      { label: "Công", value: "0,5" },
    ]);
  });
});

describe("shiftMonth", () => {
  it.each([
    ["2027-01", -1, "2026-12"],
    ["2026-12", 1, "2027-01"],
    ["2026-07", 1, "2026-08"],
    ["", 1, ""],
  ] as const)("%s dịch %i tháng thành %s", (month, delta, expected) => {
    expect(shiftMonth(month, delta)).toBe(expected);
  });
});
