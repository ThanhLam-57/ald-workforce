import { describe, expect, it } from "vitest";

import {
  attendanceBatchSaveRowSchema,
  payrollAdjustmentCreateSchema,
  payrollWorksheetValuesSchema,
} from "./index";

const attendanceRow = {
  businessDate: "2027-01-02",
  attendanceId: null,
  version: null,
  checkInAt: null,
  checkOutAt: null,
  spansNextDay: false,
  workUnits: "0",
  overtimeMinutes: 0,
  note: null,
  actualLiveMinutes: 0,
  revenueAmount: "1500000",
};

describe("số tiền/doanh số dạng chuỗi", () => {
  it.each(["1.500.000", "1,5", "abc", "1e6", "9223372036854775808"])(
    "trả lỗi validation thay vì ném exception với %j",
    (value) => {
      expect(
        attendanceBatchSaveRowSchema.safeParse({ ...attendanceRow, revenueAmount: value }).success,
      ).toBe(false);
      expect(
        attendanceBatchSaveRowSchema.safeParse({ ...attendanceRow, penaltyOverrideAmount: value })
          .success,
      ).toBe(false);
      expect(
        payrollWorksheetValuesSchema.safeParse({ days: [], components: { advance: value } })
          .success,
      ).toBe(false);
      expect(payrollAdjustmentCreateSchema.safeParse({ amount: value }).success).toBe(false);
    },
  );

  it("vẫn nhận số nguyên tới đúng giới hạn BIGINT", () => {
    for (const value of ["0", "1500000", "9223372036854775807"]) {
      expect(
        attendanceBatchSaveRowSchema.safeParse({ ...attendanceRow, revenueAmount: value }).success,
      ).toBe(true);
    }
  });
});
