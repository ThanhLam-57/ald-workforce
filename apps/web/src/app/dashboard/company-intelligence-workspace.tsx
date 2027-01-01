"use client";

import type {
  CompanyDashboardDto,
  CompanyMonthlyReportDto,
  PerformanceLevelOptionDto,
} from "@ald/contracts";
import { Button, buttonClassName } from "@ald/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { compactChartNumber, responsiveTooltipStyle, truncateChartLabel } from "./chart-format";
import { displayDate, FilterField, PageToolbar, payrollStatusLabel, StatStrip } from "./page-ui";
import { employmentStatusLabels } from "./staff-display";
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

function money(value: string): string {
  return new Intl.NumberFormat("vi-VN").format(BigInt(value));
}

function coins(value: string): string {
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} xu`;
}

async function responseData<T>(response: Response): Promise<T> {
  const payload = (await response.json()) as {
    data?: T;
    error?: { message?: string };
  };
  if (!response.ok || payload.data === undefined) {
    throw new Error(payload.error?.message ?? "Không thể tải dữ liệu.");
  }
  return payload.data;
}

export function CompanyIntelligenceWorkspace({
  branches,
}: Readonly<{ branches: readonly BranchOption[] }>) {
  const [month, setMonth] = useState(currentMonth);
  const [branchId, setBranchId] = useState("");
  const [employmentCategory, setEmploymentCategory] = useState("");
  const [employmentStatus, setEmploymentStatus] = useState("");
  const [levelId, setLevelId] = useState("");
  const [levels, setLevels] = useState<readonly PerformanceLevelOptionDto[]>([]);
  const [dashboard, setDashboard] = useState<CompanyDashboardDto | null>(null);
  const [report, setReport] = useState<CompanyMonthlyReportDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSequence = useRef(0);

  const reportParams = useMemo(() => {
    const params = new URLSearchParams({ month });
    if (branchId) params.set("branchId", branchId);
    if (employmentCategory) params.set("employmentCategory", employmentCategory);
    if (employmentStatus) params.set("employmentStatus", employmentStatus);
    if (levelId) params.set("levelId", levelId);
    return params;
  }, [branchId, employmentCategory, employmentStatus, levelId, month]);

  const load = useCallback(
    async (silent = false) => {
      const sequence = ++loadSequence.current;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const dashboardParams = new URLSearchParams({ month });
        if (branchId) dashboardParams.set("branchId", branchId);
        const [dashboardData, reportData, levelData] = await Promise.all([
          fetch(`/api/company-dashboard?${dashboardParams}`, { cache: "no-store" }).then(
            responseData<CompanyDashboardDto>,
          ),
          fetch(`/api/company-report?${reportParams}`, { cache: "no-store" }).then(
            responseData<CompanyMonthlyReportDto>,
          ),
          fetch("/api/rules/configured/levels", { cache: "no-store" }).then(
            responseData<readonly PerformanceLevelOptionDto[]>,
          ),
        ]);
        if (sequence !== loadSequence.current) return;
        setDashboard(dashboardData);
        setReport(reportData);
        setLevels(levelData);
      } catch (loadError) {
        if (sequence !== loadSequence.current) return;
        setError(loadError instanceof Error ? loadError.message : "Không thể tải báo cáo.");
      } finally {
        if (sequence === loadSequence.current) setLoading(false);
      }
    },
    [branchId, month, reportParams],
  );

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  useReportingAutoRefresh(() => load(true));

  const branchChart =
    report?.charts.revenueByBranch.map((item) => ({
      name: item.label,
      value: Number(item.value),
    })) ?? [];
  const employeeChart =
    report?.charts.revenueByEmployee.slice(0, 10).map((item) => ({
      name: item.label,
      value: Number(item.value),
    })) ?? [];
  const trendChart =
    report?.charts.revenueTrend.map((item) => ({
      date: item.businessDate.slice(8, 10),
      value: Number(item.value),
    })) ?? [];
  const bonusChart =
    report?.charts.bonusPenalty.map((item) => ({
      name: item.label,
      bonus: Number(item.bonus),
      penalty: Number(item.penalty),
    })) ?? [];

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
            {(
              [
                ["xlsx", "Tải Excel"],
                ["pdf", "Tải PDF"],
              ] as const
            ).map(([format, label]) => (
              <a
                className={buttonClassName({ variant: "secondary" })}
                href={`/api/exports/company-report?${reportParams}&format=${format}`}
                key={format}
              >
                {label}
              </a>
            ))}
          </>
        }
        title="Báo cáo công ty"
      >
        <FilterField label="Tháng">
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </FilterField>
        <FilterField label="Cơ sở">
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
            <option value="">Toàn công ty</option>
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
        <FilterField label="Cấp bậc">
          <select value={levelId} onChange={(event) => setLevelId(event.target.value)}>
            <option value="">Tất cả</option>
            {levels.map((level) => (
              <option key={level.id} value={level.id}>
                {level.code} — {level.name}
              </option>
            ))}
          </select>
        </FilterField>
      </PageToolbar>

      {error ? (
        <div className="mt-5 break-words rounded-xl bg-rose-50 p-4 text-sm text-rose-700 [overflow-wrap:anywhere]">
          {error}
        </div>
      ) : loading || !dashboard || !report ? (
        <p className="mt-5 text-sm text-slate-500">Đang tổng hợp báo cáo…</p>
      ) : (
        <>
          <StatStrip
            items={[
              { label: "Tổng xu", value: coins(dashboard.totals.revenueAmount) },
              {
                label: "Tổng công",
                value: Number(dashboard.totals.workUnits).toLocaleString("vi-VN"),
              },
              { label: "Tiền phạt", value: `${money(dashboard.totals.penalties)} ₫` },
              { label: "Tổng lương", value: `${money(dashboard.totals.payrollTotal)} ₫` },
              {
                label: "Ngày thiếu công",
                value: String(dashboard.totals.missingAttendance),
                tone: dashboard.totals.missingAttendance > 0 ? "danger" : "default",
              },
              { label: "Bảng lương chưa chốt", value: String(dashboard.totals.unreviewedPayroll) },
            ]}
          />

          <div className="mt-6 overflow-x-auto">
            <table className="attendance-table attendance-table-roomy min-w-[52rem] text-sm">
              <thead>
                <tr>
                  <th className="text-left">Cơ sở</th>
                  <th className="text-right">Tổng xu</th>
                  <th className="text-right">Công</th>
                  <th className="text-right">Phạt</th>
                  <th className="text-right">Tổng lương</th>
                  <th className="text-right">Ngày thiếu công</th>
                  <th className="text-left">Bảng lương</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.branches.map((branch) => (
                  <tr key={branch.id}>
                    <td>
                      <Button
                        className="max-w-64 whitespace-normal break-words text-left [overflow-wrap:anywhere]"
                        onClick={() => setBranchId(branch.id)}
                        size="compact"
                        variant="link"
                      >
                        {branch.code} — {branch.name}
                      </Button>
                    </td>
                    <td className="text-right">{coins(branch.revenueAmount)}</td>
                    <td className="text-right">
                      {Number(branch.workUnits).toLocaleString("vi-VN")}
                    </td>
                    <td className="text-right">{money(branch.penalties)}</td>
                    <td className="text-right">{money(branch.payrollTotal)}</td>
                    <td className="text-right">{branch.missingAttendance}</td>
                    <td>{payrollStatusLabel(branch.payrollStatus)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-6 border-t border-slate-200">
            {report.branches.map((branch) => (
              <details
                className="min-w-0 border-b border-slate-200 py-3 [overflow-wrap:anywhere]"
                key={branch.branch.id}
              >
                <summary className="cursor-pointer break-words py-1 font-semibold">
                  {branch.branch.code} — {branch.branch.name}, {branch.staff.length} nhân viên
                </summary>
                <div className="mt-4 overflow-x-auto">
                  <table className="attendance-table attendance-table-roomy min-w-[52rem] text-sm">
                    <thead>
                      <tr>
                        <th className="text-left">Nhân viên</th>
                        {report.weeks.map((week) => (
                          <th className="text-right" key={week.weekNo}>
                            Tuần {week.weekNo}
                          </th>
                        ))}
                        <th className="text-right">Tổng xu tháng</th>
                        <th className="text-right">Thưởng xu</th>
                        <th className="text-right">Thưởng tháng</th>
                        <th className="text-right">Lương cơ bản</th>
                        <th className="text-right">Thu nhập</th>
                      </tr>
                    </thead>
                    <tbody>
                      {branch.staff.map((row) => (
                        <tr key={row.staff.id}>
                          <td>
                            {row.staff.staffCode} — {row.staff.fullName}
                            <div className="text-xs text-slate-500">
                              {employmentStatusLabels[row.staff.employmentStatus]},{" "}
                              {row.staff.performanceLevel?.name ?? "Chưa xếp hạng"}
                            </div>
                          </td>
                          {row.weeks.map((week) => (
                            <td className="text-right" key={week.weekNo}>
                              {coins(week.revenueAmount)}
                            </td>
                          ))}
                          <td className="text-right">{coins(row.totals.revenueAmount)}</td>
                          <td className="text-right">{money(row.totals.revenueBonus)}</td>
                          <td className="text-right">{money(row.totals.monthlyBonus)}</td>
                          <td className="text-right">{money(row.totals.baseSalary)}</td>
                          <td className="text-right font-medium">
                            {money(row.totals.totalIncome)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </div>

          <div className="mt-8 grid gap-x-10 gap-y-7 xl:grid-cols-2">
            {[
              ["Tổng xu theo cơ sở", branchChart, "bar"],
              ["Nhân viên có xu cao nhất", employeeChart, "bar"],
              ["Xu theo ngày", trendChart, "line"],
              ["Thưởng và phạt theo cơ sở", bonusChart, "breakdown"],
            ].map(([title, data, kind]) => (
              <div className="min-w-0 overflow-hidden" key={String(title)}>
                <h2 className="break-words border-b-2 border-brand-700 pb-2 text-lg font-semibold">
                  {String(title)}
                </h2>
                <div className="mt-3 h-64 min-w-0 overflow-hidden">
                  <ResponsiveContainer height="100%" width="100%">
                    {kind === "line" ? (
                      <LineChart
                        data={data as typeof trendChart}
                        margin={{ top: 8, right: 8, bottom: 8, left: 8 }}
                      >
                        <CartesianGrid stroke="#dfe7da" vertical={false} />
                        <XAxis dataKey="date" minTickGap={12} tick={{ fontSize: 11 }} />
                        <YAxis
                          tick={{ fontSize: 11 }}
                          tickFormatter={compactChartNumber}
                          width={68}
                        />
                        <Tooltip
                          contentStyle={responsiveTooltipStyle}
                          formatter={(value) =>
                            new Intl.NumberFormat("vi-VN").format(Number(value))
                          }
                          itemStyle={{ overflowWrap: "anywhere", whiteSpace: "normal" }}
                          labelStyle={{ overflowWrap: "anywhere", whiteSpace: "normal" }}
                          wrapperStyle={{ maxWidth: "calc(100vw - 2rem)", zIndex: 60 }}
                        />
                        <Line dataKey="value" dot={false} stroke="#238a0c" strokeWidth={2} />
                      </LineChart>
                    ) : (
                      <BarChart
                        data={data as typeof bonusChart}
                        margin={{ top: 8, right: 8, bottom: 20, left: 8 }}
                      >
                        <CartesianGrid stroke="#dfe7da" vertical={false} />
                        <XAxis
                          dataKey="name"
                          height={48}
                          interval="preserveStartEnd"
                          minTickGap={16}
                          tick={{ fontSize: 11 }}
                          tickFormatter={(value) => truncateChartLabel(value, 14)}
                        />
                        <YAxis
                          tick={{ fontSize: 11 }}
                          tickFormatter={compactChartNumber}
                          width={68}
                        />
                        <Tooltip
                          contentStyle={responsiveTooltipStyle}
                          formatter={(value) =>
                            new Intl.NumberFormat("vi-VN").format(Number(value))
                          }
                          itemStyle={{ overflowWrap: "anywhere", whiteSpace: "normal" }}
                          labelStyle={{ overflowWrap: "anywhere", whiteSpace: "normal" }}
                          wrapperStyle={{ maxWidth: "calc(100vw - 2rem)", zIndex: 60 }}
                        />
                        {kind === "breakdown" ? (
                          <>
                            <Legend
                              wrapperStyle={{
                                maxWidth: "100%",
                                overflowWrap: "anywhere",
                                whiteSpace: "normal",
                              }}
                            />
                            <Bar dataKey="bonus" maxBarSize={48} fill="#2fad04" name="Thưởng" />
                            <Bar dataKey="penalty" maxBarSize={48} fill="#F43F5E" name="Phạt" />
                          </>
                        ) : (
                          <Bar dataKey="value" maxBarSize={64} fill="#238a0c" name="Số xu" />
                        )}
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>
            ))}
          </div>

          {dashboard.upcomingRules.length > 0 ? (
            <section className="mt-8">
              <h2 className="border-b-2 border-brand-700 pb-2 text-lg font-semibold">
                Quy định sắp áp dụng
              </h2>
              <ul className="text-[0.9375rem]">
                {dashboard.upcomingRules.map((rule) => (
                  <li className="border-b border-slate-200 py-2.5" key={rule.id}>
                    {rule.ruleSetName}, từ {displayDate(rule.effectiveFrom)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </section>
  );
}
