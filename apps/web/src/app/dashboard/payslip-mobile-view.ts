export type PayslipDay = Readonly<{
  businessDate: string;
  title: string;
  fields: readonly Readonly<{ label: string; value: string; tone?: "penalty" }>[];
}>;

export type PayslipDayInput = Readonly<{
  businessDate: string;
  title: string;
  checkInTime: string | null;
  checkOutTime: string | null;
  actualLiveMinutes: number;
  overtimeMinutes: number;
  workUnits: string;
  /** undefined khi công ty ẩn doanh số với nhân viên. */
  revenueAmount: string | undefined;
  dailyRevenueBonus: string;
  violationCategory: string | null;
  violationDetail: string | null;
  penalties: string;
  note: string | null;
}>;

type Formatters = Readonly<{
  coins: (value: string) => string;
  duration: (minutes: number) => string;
  money: (value: string) => string;
}>;

/** Chỉ giữ ngày và dòng có dữ liệu để phiếu trên điện thoại không đầy ô trống. */
export function payslipDays(
  rows: readonly PayslipDayInput[],
  format: Formatters,
): readonly PayslipDay[] {
  return rows.flatMap((row) => {
    const fields: { label: string; value: string; tone?: "penalty" }[] = [];
    if (row.checkInTime || row.checkOutTime) {
      fields.push({
        label: "Giờ vào – ra",
        value: `${row.checkInTime ?? "—"} – ${row.checkOutTime ?? "—"}`,
      });
    }
    if (row.actualLiveMinutes > 0) {
      fields.push({ label: "Live", value: format.duration(row.actualLiveMinutes) });
    }
    if (row.overtimeMinutes > 0) {
      fields.push({ label: "Tăng ca", value: format.duration(row.overtimeMinutes) });
    }
    if (Number(row.workUnits) > 0) {
      fields.push({ label: "Công", value: Number(row.workUnits).toLocaleString("vi-VN") });
    }
    if (row.revenueAmount !== undefined && BigInt(row.revenueAmount) !== 0n) {
      fields.push({ label: "Doanh số", value: format.coins(row.revenueAmount) });
    }
    if (BigInt(row.dailyRevenueBonus) !== 0n) {
      fields.push({ label: "Thưởng", value: format.money(row.dailyRevenueBonus) });
    }
    const violation = [row.violationCategory, row.violationDetail].filter(Boolean).join(" · ");
    if (violation) fields.push({ label: "Lỗi", value: violation });
    if (BigInt(row.penalties) !== 0n) {
      fields.push({ label: "Phạt", value: `−${format.money(row.penalties)}`, tone: "penalty" });
    }
    if (row.note) fields.push({ label: "Ghi chú", value: row.note });
    return fields.length > 0 ? [{ businessDate: row.businessDate, title: row.title, fields }] : [];
  });
}

/** Lùi hoặc tiến tháng dạng YYYY-MM; giá trị trống hoặc sai được giữ nguyên. */
export function shiftMonth(month: string, delta: number): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) return month;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1 + delta, 1))
    .toISOString()
    .slice(0, 7);
}
