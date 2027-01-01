import type { BranchStaffDto } from "@ald/contracts";

export const employmentCategoryLabels: Readonly<
  Record<BranchStaffDto["employmentCategory"], string>
> = {
  PROBATION: "Thử việc",
  OFFICIAL: "Chính thức",
  CONTRACTOR: "Hợp đồng",
  INTERN: "Thực tập",
};

export const employmentStatusLabels: Readonly<Record<BranchStaffDto["employmentStatus"], string>> =
  {
    ACTIVE: "Đang làm",
    ON_LEAVE: "Tạm nghỉ",
    TERMINATED: "Đã nghỉ việc",
  };

export function displayBusinessDate(value: string | null): string | null {
  if (!value) return null;
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

export function toTime(value: number): string {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

export function formatMoney(value: string): string {
  try {
    return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} ₫`;
  } catch {
    return value;
  }
}
