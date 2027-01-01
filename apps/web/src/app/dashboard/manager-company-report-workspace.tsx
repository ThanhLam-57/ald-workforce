"use client";

import type { ManagerCompanyReportDto } from "@ald/contracts";
import { Button } from "@ald/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { FilterField, PageToolbar, StatStrip } from "./page-ui";
import { useReportingAutoRefresh } from "./use-reporting-auto-refresh";

type BranchOption = Readonly<{ id: string; code: string; name: string }>;

function currentMonth(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}`;
}

function number(value: string): string {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value));
}

function coins(value: string): string {
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} xu`;
}

function money(value: string): string {
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} ₫`;
}

function duration(value: number): string {
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

async function responseData<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new Error("Máy chủ trả về dữ liệu không hợp lệ. Vui lòng đăng nhập lại hoặc thử lại.");
  }
  const payload = (await response.json()) as {
    data?: T;
    error?: { message?: string };
  };
  if (!response.ok || payload.data === undefined) {
    throw new Error(payload.error?.message ?? "Không thể tải báo cáo.");
  }
  return payload.data;
}

export function ManagerCompanyReportWorkspace({
  branches,
}: Readonly<{ branches: readonly BranchOption[] }>) {
  const [month, setMonth] = useState(currentMonth);
  const [branchId, setBranchId] = useState(branches.length === 1 ? branches[0]!.id : "");
  const [employmentCategory, setEmploymentCategory] = useState("");
  const [employmentStatus, setEmploymentStatus] = useState("");
  const [report, setReport] = useState<ManagerCompanyReportDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSequence = useRef(0);

  const params = useMemo(() => {
    const value = new URLSearchParams({ month });
    if (branchId) value.set("branchId", branchId);
    if (employmentCategory) value.set("employmentCategory", employmentCategory);
    if (employmentStatus) value.set("employmentStatus", employmentStatus);
    return value;
  }, [branchId, employmentCategory, employmentStatus, month]);

  const load = useCallback(
    async (silent = false) => {
      const sequence = ++loadSequence.current;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await fetch(`/api/company-report?${params}`, {
          cache: "no-store",
        }).then(responseData<ManagerCompanyReportDto>);
        if (sequence === loadSequence.current) setReport(data);
      } catch (loadError) {
        if (sequence === loadSequence.current) {
          setError(loadError instanceof Error ? loadError.message : "Không thể tải báo cáo.");
        }
      } finally {
        if (sequence === loadSequence.current) setLoading(false);
      }
    },
    [params],
  );

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  useReportingAutoRefresh(() => load(true));

  const maximumBranchRevenue = report
    ? report.charts.revenueByBranch.reduce(
        (maximum, item) => (BigInt(item.value) > maximum ? BigInt(item.value) : maximum),
        0n,
      )
    : 0n;

  return (
    <section className="min-w-0">
      <PageToolbar
        actions={
          <>
            {report ? (
              <span className="text-sm text-slate-500">
                Số liệu lúc{" "}
                {new Intl.DateTimeFormat("vi-VN", {
                  timeStyle: "short",
                  timeZone: "Asia/Ho_Chi_Minh",
                }).format(new Date(report.generatedAt))}
              </span>
            ) : null}
            <Button
              disabled={loading}
              onClick={() => void load()}
              title="Số liệu tự cập nhật mỗi 30 giây"
              type="button"
              variant="secondary"
            >
              {loading ? "Đang cập nhật…" : "Cập nhật ngay"}
            </Button>
          </>
        }
        title="Báo cáo công ty"
      >
        <FilterField label="Tháng">
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </FilterField>
        <FilterField label="Cơ sở">
          <select
            disabled={branches.length === 1}
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
          >
            {branches.length !== 1 ? <option value="">Tất cả cơ sở được phân công</option> : null}
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.code} — {branch.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Loại nhân sự">
          <select
            value={employmentCategory}
            onChange={(event) => setEmploymentCategory(event.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="OFFICIAL">Chính thức</option>
            <option value="PROBATION">Thử việc</option>
            <option value="CONTRACTOR">Hợp đồng</option>
            <option value="INTERN">Thực tập</option>
          </select>
        </FilterField>
        <FilterField label="Trạng thái">
          <select
            value={employmentStatus}
            onChange={(event) => setEmploymentStatus(event.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="ACTIVE">Đang làm</option>
            <option value="ON_LEAVE">Tạm nghỉ</option>
            <option value="TERMINATED">Đã nghỉ</option>
          </select>
        </FilterField>
      </PageToolbar>

      {error ? (
        <div className="mt-5 break-words rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 [overflow-wrap:anywhere]">
          {error}
        </div>
      ) : null}

      {report ? (
        <>
          <StatStrip
            items={[
              { label: "Tổng xu", value: coins(report.totals.revenueAmount) },
              { label: "Tổng công", value: number(report.totals.workUnits) },
              { label: "Live (giờ:phút)", value: duration(report.totals.actualLiveMinutes) },
              { label: "Tăng ca (giờ:phút)", value: duration(report.totals.overtimeMinutes) },
              {
                label: "Tiền phạt",
                value: money(report.totals.penalties),
                tone: BigInt(report.totals.penalties) > 0n ? "danger" : "default",
              },
              {
                label: "Ngày thiếu công",
                value: String(report.totals.missingAttendance),
                tone: report.totals.missingAttendance > 0 ? "danger" : "default",
              },
            ]}
          />

          <div className="mt-6 grid gap-x-10 gap-y-7 xl:grid-cols-2">
            <section>
              <h3 className="border-b-2 border-brand-700 pb-2 text-lg font-semibold">
                Xu theo cơ sở
              </h3>
              <div className="mt-4 space-y-3">
                {report.charts.revenueByBranch.map((item) => {
                  const width =
                    maximumBranchRevenue === 0n
                      ? 0
                      : Number((BigInt(item.value) * 100n) / maximumBranchRevenue);
                  return (
                    <div key={item.id}>
                      <div className="flex min-w-0 items-start justify-between gap-3 text-sm">
                        <span className="min-w-0 break-words font-medium [overflow-wrap:anywhere]">
                          {item.label}
                        </span>
                        <span className="shrink-0 text-right">{coins(item.value)}</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-brand-600"
                          style={{ width: `${width}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {report.charts.revenueByBranch.length === 0 ? (
                  <p className="text-sm text-slate-500">Chưa có dữ liệu trong phạm vi này.</p>
                ) : null}
              </div>
            </section>

            <section>
              <div>
                <h3 className="border-b-2 border-brand-700 pb-2 text-lg font-semibold">
                  Nhân viên có xu cao nhất
                </h3>
              </div>
              <div className="max-h-72 overflow-auto">
                <table className="attendance-table attendance-table-roomy text-left text-sm">
                  <thead>
                    <tr>
                      <th className="text-left">Nhân viên</th>
                      <th className="text-right">Tổng xu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.charts.revenueByEmployee.map((item) => (
                      <tr key={item.id}>
                        <td className="max-w-sm break-words [overflow-wrap:anywhere]">
                          {item.label}
                        </td>
                        <td className="text-right font-semibold">{coins(item.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          <div className="mt-6 space-y-7">
            {report.branches.map((branch) => (
              <section className="min-w-0" key={branch.branch.id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="min-w-0 break-words text-lg font-semibold [overflow-wrap:anywhere]">
                    {branch.branch.code} — {branch.branch.name}
                  </h3>
                  <span className="break-words text-sm text-slate-600 [overflow-wrap:anywhere]">
                    {branch.staff.length} nhân viên, {coins(branch.totals.revenueAmount)}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="attendance-table attendance-table-roomy min-w-[980px] text-left text-sm">
                    <thead>
                      <tr>
                        <th className="text-left">Nhân viên</th>
                        {report.weeks.map((week) => (
                          <th className="text-right" key={week.weekNo}>
                            Tuần {week.weekNo}
                          </th>
                        ))}
                        <th className="text-right">Công</th>
                        <th className="text-right">Live</th>
                        <th className="text-right">Tăng ca</th>
                        <th className="text-right">Phạt</th>
                        <th className="text-right">Ngày thiếu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {branch.staff.map((row) => (
                        <tr key={row.staff.id}>
                          <td className="max-w-72 break-words [overflow-wrap:anywhere]">
                            <p className="break-words font-semibold">{row.staff.fullName}</p>
                            <p className="break-words text-xs text-slate-500">
                              {row.staff.staffCode}
                            </p>
                          </td>
                          {row.weeks.map((week) => (
                            <td className="text-right" key={week.weekNo}>
                              {coins(week.revenueAmount)}
                            </td>
                          ))}
                          <td className="text-right">{number(row.totals.workUnits)}</td>
                          <td className="text-right">{duration(row.totals.actualLiveMinutes)}</td>
                          <td className="text-right">{duration(row.totals.overtimeMinutes)}</td>
                          <td className="text-right">{money(row.totals.penalties)}</td>
                          <td className="text-right">{row.totals.missingAttendance}</td>
                        </tr>
                      ))}
                      {branch.staff.length === 0 ? (
                        <tr>
                          <td
                            className="px-4 py-8 text-center text-slate-500"
                            colSpan={report.weeks.length + 6}
                          >
                            Không có nhân viên phù hợp bộ lọc.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        </>
      ) : loading ? (
        <div className="mt-5 rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">
          Đang tải dữ liệu trong phạm vi được phân công…
        </div>
      ) : null}
    </section>
  );
}
