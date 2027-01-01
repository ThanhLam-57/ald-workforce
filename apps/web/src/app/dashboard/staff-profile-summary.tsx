import type { BranchStaffDto } from "@ald/contracts";

import { displayBusinessDate, employmentCategoryLabels, formatMoney } from "./staff-display";

type Row = readonly [label: string, value: string | null];

function Group({ rows, title }: Readonly<{ rows: readonly Row[]; title: string }>) {
  return (
    <section>
      <h3 className="text-lg font-semibold">{title}</h3>
      <dl className="mt-2 border-t-2 border-brand-700 text-[0.9375rem]">
        {rows.map(([label, value]) => (
          <div
            className="flex min-h-10 items-baseline justify-between gap-4 border-b border-slate-200 py-2"
            key={label}
          >
            <dt className="shrink-0 text-slate-500">{label}</dt>
            <dd
              className={`min-w-0 break-words text-right ${value ? "font-medium" : "text-slate-400"}`}
            >
              {value || "Chưa cập nhật"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Hồ sơ ở chế độ xem. Lương chỉ có khi máy chủ gửi kèm và người xem có quyền. */
export function StaffProfileSummary({
  canViewSalary,
  person,
}: Readonly<{ canViewSalary: boolean; person: BranchStaffDto }>) {
  const salary: readonly Row[] =
    canViewSalary && person.baseSalaryAmount !== undefined
      ? [["Lương cơ bản", formatMoney(person.baseSalaryAmount)]]
      : [];
  return (
    <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
      <Group
        rows={[
          ["Vị trí công việc", person.jobTitle],
          ["Loại nhân sự", employmentCategoryLabels[person.employmentCategory]],
          ["Mã máy chấm công", person.attendanceMachineCode],
          ["Ngày gia nhập", displayBusinessDate(person.joinedDate)],
          ["Ngày chính thức", displayBusinessDate(person.officialDate)],
          [`Làm tại ${person.branch.code} từ`, displayBusinessDate(person.assignmentEffectiveFrom)],
          ...salary,
        ]}
        title="Công việc"
      />
      <Group
        rows={[
          ["Số điện thoại", person.phone],
          ["Email", person.email],
          ["Ngày sinh", displayBusinessDate(person.dateOfBirth)],
          ["Địa chỉ thường trú", person.permanentAddress],
          ["Địa chỉ tạm trú", person.temporaryAddress],
          ["Trường Đại học", person.university],
        ]}
        title="Cá nhân và liên hệ"
      />
      <Group
        rows={[
          ["Tên kênh TikTok", person.streamingAlias],
          ["ID kênh TikTok", person.tiktokChannelId ? `@${person.tiktokChannelId}` : null],
          ["Link Facebook", person.facebookUrl],
        ]}
        title="Kênh mạng xã hội"
      />
      <Group
        rows={[
          ["Số CCCD / CMND", person.citizenIdNumber],
          ["Tên ngân hàng", person.bankName],
          ["Số tài khoản", person.bankAccountNumber],
        ]}
        title="Ngân hàng và CCCD"
      />
    </div>
  );
}
