"use client";

import type { BranchSalesKpiAssignmentDto, BranchSalesKpiBranchDto } from "@ald/contracts";
import { Button } from "@ald/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { FilterField, PageToolbar } from "./page-ui";
import {
  currentBusinessMonth,
  EmptyNotice,
  ErrorNotice,
  formatRevenue,
  kpiApi,
  LoadingNotice,
  MonthPicker,
} from "./branch-sales-kpi-shared";

export function BranchSalesKpiAssignmentWorkspace({
  isGeneralManager,
}: Readonly<{ isGeneralManager: boolean }>) {
  const [month, setMonth] = useState(currentBusinessMonth);
  const [branchId, setBranchId] = useState("");
  const [branchOptions, setBranchOptions] = useState<readonly BranchSalesKpiBranchDto[]>([]);
  const [assignment, setAssignment] = useState<BranchSalesKpiAssignmentDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSequence = useRef(0);

  const query = useMemo(() => {
    const parameters = new URLSearchParams({ month });
    if (branchId) parameters.set("branchId", branchId);
    return parameters.toString();
  }, [branchId, month]);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    setError(null);
    try {
      const data = await kpiApi<BranchSalesKpiAssignmentDto>(
        `/api/branch-sales-kpi/assignment-form?${query}`,
      );
      if (sequence !== loadSequence.current) return;
      setAssignment(data);
      setBranchOptions((current) => {
        const byId = new Map(current.map((branch) => [branch.id, branch]));
        for (const row of data.rows) byId.set(row.branch.id, row.branch);
        return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name, "vi"));
      });
    } catch (loadError) {
      if (sequence === loadSequence.current) {
        setError(loadError instanceof Error ? loadError.message : "Không thể tải phiếu giao KPI.");
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  return (
    <section className="min-w-0">
      <PageToolbar
        actions={
          <>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[0.8125rem] font-semibold text-slate-600">
              {isGeneralManager ? "Toàn công ty" : "Cơ sở được phân công"}
            </span>
            <Button
              disabled={loading}
              onClick={() => void load()}
              type="button"
              variant="secondary"
            >
              {loading ? "Đang tải…" : "Cập nhật ngay"}
            </Button>
          </>
        }
        title="Phiếu giao KPI cơ sở"
      >
        <MonthPicker disabled={loading} value={month} onChange={setMonth} />
        <FilterField className="basis-full md:max-w-80" label="Cơ sở">
          <select
            disabled={loading}
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
          >
            <option value="">Tất cả cơ sở được xem</option>
            {branchOptions.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.code} — {branch.name}
              </option>
            ))}
          </select>
        </FilterField>
      </PageToolbar>

      <div aria-live="polite" className="mt-5">
        {loading ? <LoadingNotice>Đang tải phiếu KPI đã phát hành…</LoadingNotice> : null}
        {error ? <ErrorNotice message={error} /> : null}
      </div>

      {!loading && !error && assignment?.status === "NOT_PUBLISHED" ? (
        <div className="mt-5">
          <EmptyNotice>
            KPI tháng này chưa được giao trong phạm vi bạn được xem. KPI có thể được giao bổ sung
            trong tháng; hãy tải lại sau khi có thông báo.
          </EmptyNotice>
        </div>
      ) : null}

      {!loading && !error && assignment?.status === "PUBLISHED" && assignment.rows.length === 0 ? (
        <div className="mt-5">
          <EmptyNotice>Không có cơ sở phù hợp bộ lọc.</EmptyNotice>
        </div>
      ) : null}

      {!loading && !error && assignment?.status === "PUBLISHED" && assignment.rows.length > 0 ? (
        <>
          <div className="mt-5 max-w-full overflow-x-auto">
            <table className="attendance-table attendance-table-roomy min-w-[1240px] text-left text-sm">
              <caption className="sr-only">
                Phiếu giao KPI cơ sở gồm KPI 100% và mức tiền tối thiểu của từng xếp loại
              </caption>
              <thead>
                <tr>
                  <th className="!left-0 !z-30 min-w-56">Cơ sở</th>
                  <th className="min-w-56">Quản lý phụ trách</th>
                  <th className="text-right">KPI 100%</th>
                  {assignment.rows[0]?.gradeThresholds.map((threshold) => (
                    <th className="text-right" key={threshold.code}>
                      {threshold.code}
                      {threshold.name !== threshold.code ? (
                        <span className="block font-normal">{threshold.name}</span>
                      ) : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {assignment.rows.map((row) => (
                  <tr key={row.targetId}>
                    <th className="sticky left-0 z-10 bg-white text-left font-semibold">
                      <span className="block">{row.branch.code}</span>
                      <span className="block font-normal text-slate-500">{row.branch.name}</span>
                    </th>
                    <td>
                      {row.responsibleManager
                        ? `${row.responsibleManager.staffCode} — ${row.responsibleManager.fullName}`
                        : "–"}
                    </td>
                    <td className="text-right font-semibold">
                      {formatRevenue(row.finalTargetAmount, assignment.revenueUnit)}
                    </td>
                    {row.gradeThresholds.map((threshold) => (
                      <td className="text-right" key={threshold.code}>
                        {formatRevenue(threshold.minimumAmount, assignment.revenueUnit)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm text-slate-600">
            Mỗi cột xếp loại là doanh số tối thiểu cần đạt, đã làm tròn lên từ KPI 100%.
          </p>
        </>
      ) : null}
    </section>
  );
}
