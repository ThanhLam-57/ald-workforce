"use client";

import type { BranchSalesKpiBranchDto, BranchSalesKpiReportDto } from "@ald/contracts";
import { Button } from "@ald/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { IntegerInput } from "./integer-input";
import { FilterField, PageToolbar, StatStrip } from "./page-ui";
import {
  currentBusinessMonth,
  amountOrEmpty,
  EmptyNotice,
  ErrorNotice,
  formatBasisPoints,
  formatMonth,
  formatRevenue,
  inputClassName,
  kpiApi,
  LoadingNotice,
  MonthPicker,
  StatusBadge,
} from "./branch-sales-kpi-shared";

function chartWidth(completionBps: string | null): number {
  if (completionBps === null) return 0;
  const value = BigInt(completionBps);
  const clamped = value < 0n ? 0n : value > 16_000n ? 16_000n : value;
  return Number((clamped * 100n) / 16_000n);
}

function gradeTone(
  grade: BranchSalesKpiReportDto["rows"][number]["gradeCode"],
): "slate" | "rose" | "amber" | "sky" | "emerald" {
  if (!grade) return "slate";
  if (grade === "D") return "rose";
  if (grade === "C" || grade === "B-") return "amber";
  if (grade === "B" || grade === "B+") return "sky";
  return "emerald";
}

export function BranchSalesKpiReportWorkspace({
  isGeneralManager,
}: Readonly<{ isGeneralManager: boolean }>) {
  const [month, setMonth] = useState(currentBusinessMonth);
  const [branchId, setBranchId] = useState("");
  const [branchOptions, setBranchOptions] = useState<readonly BranchSalesKpiBranchDto[]>([]);
  const [report, setReport] = useState<BranchSalesKpiReportDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [correctionTargetId, setCorrectionTargetId] = useState("");
  const [correctionAmount, setCorrectionAmount] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [correctionMessage, setCorrectionMessage] = useState<string | null>(null);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const loadSequence = useRef(0);

  const query = useMemo(() => {
    const parameters = new URLSearchParams({ month });
    if (branchId) parameters.set("branchId", branchId);
    return parameters.toString();
  }, [branchId, month]);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await kpiApi<BranchSalesKpiReportDto>(`/api/branch-sales-kpi/reports?${query}`);
      if (sequence !== loadSequence.current) return;
      setReport(data);
      setCorrectionError(null);
      setCorrectionTargetId("");
      setCorrectionAmount("");
      setBranchOptions((current) => {
        const byId = new Map(current.map((branch) => [branch.id, branch]));
        for (const row of data.rows) byId.set(row.branch.id, row.branch);
        return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name, "vi"));
      });
    } catch (loadError) {
      if (sequence === loadSequence.current) {
        setLoadError(loadError instanceof Error ? loadError.message : "Không thể tải báo cáo KPI.");
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  const year = month.slice(0, 4);

  const correctResult = async () => {
    if (!report || report.scope !== "INTERNAL" || !report.planId) return;
    const row = report.rows.find((item) => item.targetId === correctionTargetId);
    if (!row?.resultId || !row.resultVersion || !correctionAmount || !correctionReason.trim()) {
      return;
    }
    if (
      !window.confirm(
        "Thay kết quả đã chốt bằng số mới? Kết quả hiện tại vẫn được giữ trong lịch sử.",
      )
    ) {
      return;
    }
    setCorrecting(true);
    setCorrectionMessage(null);
    setCorrectionError(null);
    try {
      await kpiApi<BranchSalesKpiReportDto>(
        `/api/branch-sales-kpi/plans/${encodeURIComponent(report.planId)}/corrections`,
        {
          method: "POST",
          body: JSON.stringify({
            targetId: row.targetId,
            previousResultId: row.resultId,
            previousResultVersion: row.resultVersion,
            finalActualAmount: correctionAmount,
            reason: correctionReason,
          }),
        },
      );
      setCorrectionMessage("Đã lưu kết quả mới.");
      setCorrectionReason("");
      await load();
    } catch (correctionError) {
      setCorrectionError(
        correctionError instanceof Error ? correctionError.message : "Không thể lưu kết quả mới.",
      );
    } finally {
      setCorrecting(false);
    }
  };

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
        title="Báo cáo KPI và xếp loại quản lý"
      >
        <MonthPicker disabled={loading || correcting} value={month} onChange={setMonth} />
        <FilterField className="basis-full md:max-w-80" label="Cơ sở">
          <select
            disabled={loading || correcting}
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
        {loading ? <LoadingNotice>Đang tải báo cáo…</LoadingNotice> : null}
        {loadError ? <ErrorNotice message={loadError} /> : null}
      </div>

      {!loading && !loadError && report ? (
        <>
          <StatStrip
            items={[
              {
                label: "Tổng KPI",
                value: formatRevenue(report.totals.targetAmount, report.revenueUnit),
              },
              {
                label: "Tổng thực đạt",
                value: formatRevenue(report.totals.actualAmount, report.revenueUnit),
              },
              { label: "Hoàn thành", value: formatBasisPoints(report.totals.completionBps) },
              {
                label: "Cơ sở đã chốt",
                value: `${report.totals.completeBranchCount}/${report.totals.totalBranchCount}`,
              },
              ...(report.scope === "INTERNAL"
                ? [
                    {
                      label: "KPI TikTok toàn công ty",
                      value: formatRevenue(report.companyTargetAmount, report.revenueUnit),
                    },
                    {
                      label: "Chênh lệch phân bổ",
                      value: formatRevenue(report.allocationDifferenceAmount, report.revenueUnit),
                    },
                  ]
                : []),
            ]}
          />

          {report.rows.length === 0 ? (
            <div className="mt-5">
              <EmptyNotice>Tháng này chưa giao KPI và chưa có kết quả.</EmptyNotice>
            </div>
          ) : (
            <div className="mt-6 max-w-full overflow-x-auto">
              <table
                className={`attendance-table attendance-table-roomy text-left text-sm ${report.scope === "INTERNAL" ? "min-w-[2000px]" : "min-w-[1080px]"}`}
              >
                <caption className="sr-only">Chi tiết KPI và xếp loại quản lý theo cơ sở</caption>
                <thead>
                  <tr>
                    <th className="!left-0 !z-30 min-w-56" scope="col">
                      Cơ sở
                    </th>
                    <th className="min-w-56" scope="col">
                      Quản lý phụ trách
                    </th>
                    <th className="text-right" scope="col">
                      KPI
                    </th>
                    <th className="text-right" scope="col">
                      Thực đạt
                    </th>
                    <th className="text-right" scope="col">
                      Hoàn thành
                    </th>
                    <th className="text-center" scope="col">
                      Xếp loại
                    </th>
                    <th className="text-right" scope="col">
                      Chênh lệch
                    </th>
                    {report.scope === "INTERNAL" ? (
                      <>
                        <th className="text-right" scope="col">
                          KPI công thức
                        </th>
                        <th className="text-right" scope="col">
                          % điều chỉnh
                        </th>
                        <th className="text-right" scope="col">
                          Thực đạt từ Live
                        </th>
                        <th className="text-right" scope="col">
                          Thực đạt nhập tay
                        </th>
                        <th className="min-w-80" scope="col">
                          Ghi chú
                        </th>
                      </>
                    ) : null}
                    <th scope="col">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((row) => (
                    <tr key={row.targetId}>
                      <th
                        className="sticky left-0 z-10 bg-white text-left font-semibold"
                        scope="row"
                      >
                        <span className="block">{row.branch.code}</span>
                        <span className="block font-normal text-slate-500">{row.branch.name}</span>
                      </th>
                      <td>
                        {row.responsibleManager
                          ? `${row.responsibleManager.staffCode} — ${row.responsibleManager.fullName}`
                          : "–"}
                      </td>
                      <td className="text-right font-medium">
                        {formatRevenue(row.finalTargetAmount, report.revenueUnit)}
                      </td>
                      <td className="text-right">
                        {formatRevenue(row.finalActualAmount, report.revenueUnit)}
                      </td>
                      <td className="text-right">{formatBasisPoints(row.completionBps)}</td>
                      <td className="text-center">
                        <StatusBadge tone={gradeTone(row.gradeCode)}>
                          {row.gradeCode ?? "Chờ"}
                        </StatusBadge>
                      </td>
                      <td className="text-right">
                        {formatRevenue(row.varianceAmount, report.revenueUnit)}
                      </td>
                      {"formulaTargetAmount" in row ? (
                        <>
                          <td className="text-right">
                            {formatRevenue(row.formulaTargetAmount, report.revenueUnit)}
                          </td>
                          <td className="text-right">{formatBasisPoints(row.adjustmentBps)}</td>
                          <td className="text-right">
                            {formatRevenue(row.sourceActualAmount, report.revenueUnit)}
                          </td>
                          <td className="text-right">
                            {formatRevenue(row.actualOverrideAmount, report.revenueUnit)}
                          </td>
                          <td className="text-xs leading-5 text-slate-600">
                            {row.directorOverrideReason ? (
                              <span className="block">
                                {row.formulaTargetAmount === null
                                  ? "Lý do nhập KPI:"
                                  : "Điều chỉnh KPI:"}{" "}
                                {row.directorOverrideReason}
                              </span>
                            ) : null}
                            {row.actualOverrideReason ? (
                              <span className="block">
                                Sửa thực đạt: {row.actualOverrideReason}
                              </span>
                            ) : null}
                            {row.correctionReason ? (
                              <span className="block">Sửa kết quả: {row.correctionReason}</span>
                            ) : null}
                            {row.closeReason ? (
                              <span className="block">Chốt tháng: {row.closeReason}</span>
                            ) : null}
                            {!row.directorOverrideReason &&
                            !row.actualOverrideReason &&
                            !row.correctionReason &&
                            !row.closeReason
                              ? "–"
                              : null}
                          </td>
                        </>
                      ) : null}
                      <td>
                        <StatusBadge tone={row.status === "CLOSED" ? "emerald" : "amber"}>
                          {row.status === "CLOSED" ? "Đã chốt" : "Chờ kết quả"}
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {report.scope === "INTERNAL" &&
          report.planId &&
          report.rows.some((row) => row.status === "CLOSED") ? (
            <details className="mt-5 border-y border-slate-200 py-3">
              <summary className="cursor-pointer font-semibold">Sửa sai kết quả đã chốt</summary>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                Kết quả mới thay cho kết quả hiện tại. Bản cũ vẫn được giữ trong lịch sử.
              </p>
              <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_1fr_1.5fr_auto] lg:items-end">
                <label className="grid gap-1 text-sm font-medium text-slate-700">
                  Cơ sở
                  <select
                    className={inputClassName}
                    disabled={correcting}
                    value={correctionTargetId}
                    onChange={(event) => {
                      const targetId = event.target.value;
                      const row = report.rows.find((item) => item.targetId === targetId);
                      setCorrectionTargetId(targetId);
                      setCorrectionAmount(row?.finalActualAmount ?? "");
                      setCorrectionMessage(null);
                      setCorrectionError(null);
                    }}
                  >
                    <option value="">Chọn kết quả</option>
                    {report.rows
                      .filter((row) => row.status === "CLOSED")
                      .map((row) => (
                        <option key={row.targetId} value={row.targetId}>
                          {row.branch.code} — {row.branch.name}, bản {row.resultRevision}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-medium text-slate-700">
                  Doanh số đúng
                  <IntegerInput
                    className={inputClassName}
                    disabled={correcting}
                    value={correctionAmount}
                    onValueChange={(next) => {
                      setCorrectionAmount(amountOrEmpty(next));
                      setCorrectionError(null);
                    }}
                  />
                </label>
                <label className="grid gap-1 text-sm font-medium text-slate-700">
                  Lý do sửa
                  <input
                    className={inputClassName}
                    disabled={correcting}
                    maxLength={500}
                    value={correctionReason}
                    onChange={(event) => {
                      setCorrectionReason(event.target.value);
                      setCorrectionError(null);
                    }}
                  />
                </label>
                <Button
                  disabled={
                    correcting ||
                    !correctionTargetId ||
                    !correctionAmount ||
                    !correctionReason.trim()
                  }
                  onClick={() => void correctResult()}
                  type="button"
                  variant="secondary"
                >
                  {correcting ? "Đang lưu…" : "Lưu kết quả đúng"}
                </Button>
              </div>
              {correctionMessage ? (
                <p aria-live="polite" className="mt-3 text-sm text-brand-700">
                  {correctionMessage}
                </p>
              ) : null}
              {correctionError ? (
                <div className="mt-3">
                  <ErrorNotice message={correctionError} />
                </div>
              ) : null}
            </details>
          ) : null}

          <section aria-labelledby="branch-kpi-year-chart-title" className="mt-8">
            <h2
              className="border-b-2 border-brand-700 pb-2 text-lg font-semibold"
              id="branch-kpi-year-chart-title"
            >
              12 tháng năm {year}
            </h2>
            <div className="max-w-full overflow-x-auto">
              <table className="attendance-table attendance-table-roomy min-w-[46rem] text-left text-sm">
                <caption className="sr-only">Tổng hợp KPI 12 tháng năm {year}</caption>
                <thead>
                  <tr>
                    <th scope="col">Tháng</th>
                    <th className="text-right" scope="col">
                      KPI
                    </th>
                    <th className="text-right" scope="col">
                      Thực đạt
                    </th>
                    <th className="w-[34%]" scope="col">
                      Hoàn thành
                    </th>
                    <th className="text-right" scope="col">
                      Cơ sở đã chốt
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {report.yearSummary.map((item) => (
                    <tr key={item.month}>
                      <th className="text-left font-normal" scope="row">
                        {formatMonth(item.month)}
                      </th>
                      <td className="text-right">
                        {formatRevenue(
                          item.totalTargetAmount,
                          item.revenueUnit ?? report.revenueUnit,
                        )}
                      </td>
                      <td className="text-right">
                        {formatRevenue(
                          item.totalActualAmount,
                          item.revenueUnit ?? report.revenueUnit,
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-3">
                          <span className="w-16 shrink-0 text-right">
                            {formatBasisPoints(item.completionBps)}
                          </span>
                          <span aria-hidden="true" className="h-2.5 flex-1 bg-slate-100">
                            <span
                              className="block h-full bg-brand-700"
                              style={{ width: `${chartWidth(item.completionBps)}%` }}
                            />
                          </span>
                        </div>
                      </td>
                      <td className="text-right">
                        {item.completeBranchCount}/{item.totalBranchCount}
                      </td>
                    </tr>
                  ))}
                  {report.yearSummary.length === 0 ? (
                    <tr>
                      <td className="text-slate-500" colSpan={5}>
                        Chưa có dữ liệu năm.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </section>
  );
}
