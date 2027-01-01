import type { BranchStaffDto } from "@ald/contracts";

import {
  displayBusinessDate,
  employmentCategoryLabels,
  employmentStatusLabels,
  toTime,
} from "./staff-display";

function Missing({ children }: Readonly<{ children: string }>) {
  return (
    <span className="whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
      {children}
    </span>
  );
}

const empty = <span className="text-slate-400">–</span>;

const statusClassNames = {
  ACTIVE: "bg-brand-100 text-brand-800",
  ON_LEAVE: "bg-amber-100 text-amber-900",
  TERMINATED: "bg-slate-200 text-slate-700",
} as const;

export function StaffStatusBadge({
  children,
  status,
}: Readonly<{ children?: string | undefined; status: BranchStaffDto["employmentStatus"] }>) {
  return (
    <span
      className={`inline-block shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[0.8125rem] font-semibold ${statusClassNames[status]}`}
    >
      {children ?? employmentStatusLabels[status]}
    </span>
  );
}

/** Danh sách nhân viên của cơ sở: bấm vào dòng hoặc tên để mở hồ sơ. */
export function StaffListTable({
  emptyMessage,
  onSelect,
  staff,
}: Readonly<{
  emptyMessage: string;
  onSelect: (person: BranchStaffDto) => void;
  staff: readonly BranchStaffDto[];
}>) {
  return (
    <div className="isolate max-h-[calc(100dvh-12rem)] min-h-56 overflow-auto max-md:max-h-none">
      <table className="attendance-table attendance-table-roomy min-w-[1080px] text-left text-sm [&_tbody_tr:hover>*]:bg-brand-50">
        <thead>
          <tr>
            <th className="left-0 !z-30">Nhân viên</th>
            <th>Mã máy</th>
            <th>Kênh TikTok</th>
            <th>Số điện thoại</th>
            <th>Ngày thử việc</th>
            <th>Ngày chính thức</th>
            <th>Ca làm</th>
            <th>Loại nhân sự</th>
            <th>Trạng thái</th>
          </tr>
        </thead>
        <tbody>
          {staff.map((person) => (
            <tr className="group cursor-pointer" key={person.id} onClick={() => onSelect(person)}>
              <th className="sticky left-0 z-10 bg-white font-normal" scope="row">
                <button
                  className="rounded text-left font-semibold text-brand-700 underline-offset-4 group-hover:underline"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelect(person);
                  }}
                  type="button"
                >
                  {person.fullName}
                </button>
                <span className="block text-xs text-slate-500">{person.staffCode}</span>
              </th>
              <td>{person.attendanceMachineCode ?? <Missing>Chưa có</Missing>}</td>
              <td>
                {person.streamingAlias ?? (person.tiktokChannelId ? null : empty)}
                {person.tiktokChannelId ? (
                  <span className="block text-xs text-slate-500">@{person.tiktokChannelId}</span>
                ) : null}
              </td>
              <td className="whitespace-nowrap">{person.phone ?? empty}</td>
              <td className="whitespace-nowrap">
                {displayBusinessDate(person.joinedDate) ?? empty}
              </td>
              <td className="whitespace-nowrap">
                {displayBusinessDate(person.officialDate) ?? empty}
              </td>
              <td className="whitespace-nowrap">
                {person.currentSchedule ? (
                  `${toTime(person.currentSchedule.scheduledStartMinutes)}–${toTime(
                    person.currentSchedule.scheduledEndMinutes,
                  )}`
                ) : (
                  <Missing>Chưa có ca</Missing>
                )}
              </td>
              <td className="whitespace-nowrap">
                {employmentCategoryLabels[person.employmentCategory]}
              </td>
              <td>
                <StaffStatusBadge status={person.employmentStatus} />
              </td>
            </tr>
          ))}
          {staff.length === 0 ? (
            <tr>
              <td className="text-slate-500" colSpan={9}>
                {emptyMessage}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}
