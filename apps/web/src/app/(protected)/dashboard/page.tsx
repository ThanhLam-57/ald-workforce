import type {
  CompanyDashboardDto,
  ManagerCompanyReportDto,
  PayrollPeriodDto,
} from "@ald/contracts";
import { DomainError, toBusinessDateString } from "@ald/domain";
import { buttonClassName } from "@ald/ui";
import Link from "next/link";

import { DashboardFreshness } from "@/app/dashboard/dashboard-freshness";
import { displayDate, displayMonth, payrollStatusLabel, StatStrip } from "@/app/dashboard/page-ui";
import { getCompanyDashboard } from "@/server/company-dashboard-service";
import { getManagerCompanyReport } from "@/server/company-report-service";
import { listPayrollPeriods } from "@/server/payroll-service";

import { PageHeader } from "../page-header";
import { requirePageActor } from "../page-access";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function money(value: string): string {
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} ₫`;
}

function coins(value: string): string {
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} xu`;
}

function decimal(value: string): string {
  return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(value));
}

function minutes(value: number): string {
  const hours = Math.floor(value / 60);
  const remaining = value % 60;
  return hours > 0 ? `${hours} giờ ${remaining} phút` : `${remaining} phút`;
}

type Task = Readonly<{ count: number; href: string; label: string }>;

function TaskList({ tasks }: Readonly<{ tasks: readonly Task[] }>) {
  const open = tasks.filter((task) => task.count > 0);
  return (
    <section>
      <h2 className="text-lg font-semibold">Việc cần làm</h2>
      {open.length === 0 ? (
        <p className="mt-2 border-t-2 border-brand-700 py-3 text-[0.9375rem] text-slate-600">
          Không còn việc nào trong tháng này.
        </p>
      ) : (
        <ul className="mt-2 border-t-2 border-brand-700 text-[0.9375rem]">
          {open.map((task) => (
            <li className="border-b border-slate-200" key={task.label}>
              <Link
                className="flex min-h-12 items-center gap-3 py-2 hover:bg-brand-50"
                href={task.href}
              >
                <strong className="min-w-9 rounded bg-amber-100 px-2 py-0.5 text-center text-amber-900">
                  {task.count}
                </strong>
                <span className="min-w-0 flex-1">{task.label}</span>
                <span className="font-semibold text-brand-700">Mở</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SectionLink({ href, children }: Readonly<{ href: string; children: string }>) {
  return (
    <Link className="text-sm font-semibold text-brand-700 underline underline-offset-4" href={href}>
      {children}
    </Link>
  );
}

function GeneralManagerDashboard({ dashboard }: Readonly<{ dashboard: CompanyDashboardDto }>) {
  return (
    <>
      <StatStrip
        className=""
        items={[
          { label: "Tổng xu", value: coins(dashboard.totals.revenueAmount) },
          { label: "Tổng công", value: decimal(dashboard.totals.workUnits) },
          {
            label: "Tiền phạt",
            value: money(dashboard.totals.penalties),
            tone: BigInt(dashboard.totals.penalties) > 0n ? "danger" : "default",
          },
          { label: "Tổng lương", value: money(dashboard.totals.payrollTotal) },
        ]}
      />
      <div className="mt-6 grid min-w-0 gap-x-10 gap-y-7 xl:grid-cols-[1.6fr_1fr]">
        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Theo cơ sở</h2>
            <SectionLink href="/company-report">Xem báo cáo đầy đủ</SectionLink>
          </div>
          <div className="mt-1 overflow-x-auto">
            <table className="attendance-table attendance-table-roomy min-w-[38rem] text-[0.9375rem]">
              <thead>
                <tr>
                  <th className="text-left">Cơ sở</th>
                  <th className="text-right">Doanh số</th>
                  <th className="text-right">Ngày thiếu công</th>
                  <th className="text-left">Bảng lương</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.branches.map((branch) => (
                  <tr key={branch.id}>
                    <td>
                      <span className="font-semibold">{branch.code}</span>
                      <span className="ml-2 text-slate-500">{branch.name}</span>
                    </td>
                    <td className="text-right">{coins(branch.revenueAmount)}</td>
                    <td className="text-right">
                      {branch.missingAttendance > 0 ? (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
                          {branch.missingAttendance}
                        </span>
                      ) : (
                        "0"
                      )}
                    </td>
                    <td>{payrollStatusLabel(branch.payrollStatus)}</td>
                  </tr>
                ))}
                {dashboard.branches.length === 0 ? (
                  <tr>
                    <td className="text-slate-500" colSpan={4}>
                      Chưa có dữ liệu cơ sở trong tháng này.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid content-start gap-7">
          <TaskList
            tasks={[
              {
                count: dashboard.totals.missingAttendance,
                href: "/attendance",
                label: "ngày chưa chấm công",
              },
              {
                count: dashboard.totals.unreviewedPayroll,
                href: "/payroll",
                label: "bảng lương chưa chốt",
              },
            ]}
          />
          {dashboard.upcomingRules.length ? (
            <section>
              <h2 className="text-lg font-semibold">Quy định sắp áp dụng</h2>
              <ul className="mt-2 border-t-2 border-brand-700 text-[0.9375rem]">
                {dashboard.upcomingRules.slice(0, 6).map((rule) => (
                  <li
                    className="flex min-h-11 items-center justify-between gap-3 border-b border-slate-200 py-2"
                    key={rule.id}
                  >
                    <span className="min-w-0">{rule.ruleSetName}</span>
                    <span className="shrink-0 text-slate-500">
                      từ {displayDate(rule.effectiveFrom)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}

function ManagerDashboard({ report }: Readonly<{ report: ManagerCompanyReportDto }>) {
  const staffIds = new Set(
    report.branches.flatMap((branch) => branch.staff.map((row) => row.staff.id)),
  );
  const totals = report.totals;

  if (report.branches.length === 0) {
    return (
      <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
        Bạn chưa được phân công cơ sở. Hãy báo Tổng quản lý.
      </p>
    );
  }
  return (
    <>
      <StatStrip
        className=""
        items={[
          { label: "Nhân viên", value: String(staffIds.size) },
          { label: "Tổng xu", value: coins(totals.revenueAmount) },
          { label: "Tổng công", value: decimal(totals.workUnits) },
          { label: "Live", value: minutes(totals.actualLiveMinutes) },
          { label: "Tăng ca", value: minutes(totals.overtimeMinutes) },
          {
            label: "Tiền phạt",
            value: money(totals.penalties),
            tone: BigInt(totals.penalties) > 0n ? "danger" : "default",
          },
        ]}
      />
      <div className="mt-6 grid min-w-0 gap-x-10 gap-y-7 xl:grid-cols-[1.6fr_1fr]">
        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Theo cơ sở</h2>
            <SectionLink href="/company-report">Xem báo cáo chi tiết</SectionLink>
          </div>
          <div className="mt-1 overflow-x-auto">
            <table className="attendance-table attendance-table-roomy min-w-[44rem] text-[0.9375rem]">
              <thead>
                <tr>
                  <th className="text-left">Cơ sở</th>
                  <th className="text-right">Nhân viên</th>
                  <th className="text-right">Tổng xu</th>
                  <th className="text-right">Công</th>
                  <th className="text-right">Live</th>
                  <th className="text-right">Phạt</th>
                </tr>
              </thead>
              <tbody>
                {report.branches.map((branch) => (
                  <tr key={branch.branch.id}>
                    <td>
                      <span className="font-semibold">{branch.branch.code}</span>
                      <span className="ml-2 text-slate-500">{branch.branch.name}</span>
                    </td>
                    <td className="text-right">{branch.staff.length}</td>
                    <td className="text-right">{coins(branch.totals.revenueAmount)}</td>
                    <td className="text-right">{decimal(branch.totals.workUnits)}</td>
                    <td className="text-right">{minutes(branch.totals.actualLiveMinutes)}</td>
                    <td className="text-right">{money(branch.totals.penalties)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <TaskList
          tasks={[
            { count: totals.missingAttendance, href: "/attendance", label: "ngày chưa chấm công" },
          ]}
        />
      </div>
    </>
  );
}

function EmployeeDashboard({ period }: Readonly<{ period: PayrollPeriodDto | null }>) {
  const entry = period?.entries[0] ?? null;
  return (
    <div className="max-w-xl">
      {period && entry ? (
        <section className="border-t-2 border-brand-700 pt-4">
          <h2 className="text-[0.9375rem] text-slate-600">
            Thực nhận tháng {displayMonth(period.month)}, {period.branch.name}
          </h2>
          <p className="mt-1 text-4xl font-bold text-brand-700">{money(entry.totalIncome)}</p>
        </section>
      ) : (
        <p className="rounded-lg bg-slate-50 p-4 text-[0.9375rem] leading-6 text-slate-600">
          Bạn chưa có phiếu lương nào được gửi, hoặc công ty đang tắt phần tự xem phiếu.
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-3">
        <Link
          className={buttonClassName({ className: "min-h-11 max-sm:flex-1" })}
          href="/my-payslips"
        >
          Xem phiếu lương
        </Link>
        <Link
          className={buttonClassName({
            className: "min-h-11 max-sm:flex-1",
            variant: "secondary",
          })}
          href="/settings/security"
        >
          Đổi mật khẩu
        </Link>
      </div>
    </div>
  );
}

export default async function DashboardPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER", "LIVE_EMPLOYEE"]);
  const month = toBusinessDateString(new Date()).slice(0, 7);

  if (actor.role === "GENERAL_MANAGER") {
    const dashboard = await getCompanyDashboard(actor, { month });
    return (
      <>
        <PageHeader
          actions={<DashboardFreshness />}
          title={`Tổng quan công ty, tháng ${displayMonth(month)}`}
        />
        <GeneralManagerDashboard dashboard={dashboard} />
      </>
    );
  }

  if (actor.role === "TRAINING_MANAGER") {
    const report = await getManagerCompanyReport(actor, { month });
    return (
      <>
        <PageHeader
          actions={<DashboardFreshness />}
          title={`Tổng quan cơ sở, tháng ${displayMonth(month)}`}
        />
        <ManagerDashboard report={report} />
      </>
    );
  }

  let recentPeriod: PayrollPeriodDto | null = null;
  try {
    recentPeriod = (await listPayrollPeriods(actor, {}))[0] ?? null;
  } catch (error) {
    if (!(error instanceof DomainError) || error.code !== "FORBIDDEN") throw error;
  }
  return (
    <>
      <PageHeader title="Tổng quan của tôi" />
      <EmployeeDashboard period={recentPeriod} />
    </>
  );
}
