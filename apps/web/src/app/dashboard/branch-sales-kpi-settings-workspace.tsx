"use client";

import type {
  BranchSalesKpiPlanDto,
  BranchSalesKpiPolicyConfig,
  BranchSalesKpiPolicyDto,
  BranchSalesKpiPolicyVersionDto,
  BranchSalesKpiTargetDto,
} from "@ald/contracts";
import { Button } from "@ald/ui";
import type { KeyboardEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { IntegerInput } from "./integer-input";
import { displayDate, FilterField, PageToolbar, StatStrip } from "./page-ui";
import { useUnsavedChangesGuard } from "./use-unsaved-changes-guard";
import {
  currentBusinessMonth,
  amountOrEmpty,
  EmptyNotice,
  ErrorNotice,
  formatBasisPoints,
  formatMonth,
  formatRevenue,
  inputClassName,
  KpiApiError,
  kpiApi,
  LoadingNotice,
  MonthPicker,
  StatusBadge,
} from "./branch-sales-kpi-shared";

type TargetDraft = Readonly<{
  responsibleManagerStaffId: string;
  manualBaseline: boolean;
  baselinePreviousTargetAmount: string;
  baselinePreviousActualAmount: string;
  baselineReason: string;
  directorOverrideAmount: string;
  directorOverrideReason: string;
}>;

type TargetDrafts = Readonly<Record<string, TargetDraft>>;

const statusLabels = {
  DRAFT: "Bản nháp",
  PUBLISHED: "Đã giao",
  SUPERSEDED: "Đã thay thế",
} as const;

const policyStatusLabels: Readonly<Record<BranchSalesKpiPolicyVersionDto["status"], string>> = {
  DRAFT: "Bản nháp",
  SCHEDULED: "Đã lên lịch",
  ACTIVE: "Đang áp dụng",
  RETIRED: "Đã ngừng",
};

const targetStatusLabels = {
  MISSING_BASELINE: "Chưa nhập KPI",
  READY: "Sẵn sàng",
  OVERRIDDEN: "Đã nhập thủ công",
} as const;

const allocationLabels = {
  BELOW: "Thấp hơn KPI công ty",
  EQUAL: "Khớp KPI công ty",
  ABOVE: "Cao hơn KPI công ty",
  INCOMPLETE: "Chưa đủ dữ liệu",
} as const;

function draftFromTarget(target: BranchSalesKpiTargetDto): TargetDraft {
  return {
    responsibleManagerStaffId: target.responsibleManager?.id ?? "",
    manualBaseline: target.sourceType === "MANUAL_BASELINE" || target.status === "MISSING_BASELINE",
    baselinePreviousTargetAmount:
      target.sourceType === "MANUAL_BASELINE" ? (target.previousTargetAmount ?? "") : "",
    baselinePreviousActualAmount:
      target.sourceType === "MANUAL_BASELINE" ? (target.previousActualAmount ?? "") : "",
    baselineReason: target.sourceType === "MANUAL_BASELINE" ? (target.baselineReason ?? "") : "",
    directorOverrideAmount: target.directorOverrideAmount ?? "",
    directorOverrideReason: target.directorOverrideReason ?? "",
  };
}

function draftsFromPlan(plan: BranchSalesKpiPlanDto | null): TargetDrafts {
  return Object.fromEntries(
    (plan?.targets ?? []).map((target) => [target.id, draftFromTarget(target)]),
  );
}

function finalTargetAmountFromDraft(
  target: BranchSalesKpiTargetDto,
  draft: TargetDraft,
): string | null {
  if (draft.directorOverrideAmount) return draft.directorOverrideAmount;
  if (target.directorOverrideAmount) return target.formulaTargetAmount;
  return target.finalTargetAmount;
}

function moveKpiGridFocus(event: KeyboardEvent<HTMLElement>) {
  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (
    event.currentTarget.tagName === "SELECT" &&
    (event.key === "ArrowUp" || event.key === "ArrowDown")
  ) {
    return;
  }

  const currentRow = Number(event.currentTarget.dataset.kpiRow);
  const currentColumn = Number(event.currentTarget.dataset.kpiCol);
  if (!Number.isInteger(currentRow) || !Number.isInteger(currentColumn)) return;

  const table = event.currentTarget.closest("table");
  if (!table) return;
  event.preventDefault();

  const candidates = Array.from(table.querySelectorAll<HTMLElement>("[data-kpi-input]"))
    .filter((element) => !element.matches(":disabled"))
    .map((element) => ({
      column: Number(element.dataset.kpiCol),
      element,
      row: Number(element.dataset.kpiRow),
    }))
    .filter(({ column, row }) => Number.isInteger(column) && Number.isInteger(row));

  const next = candidates
    .filter(({ column, row }) => {
      if (event.key === "ArrowLeft") return row === currentRow && column < currentColumn;
      if (event.key === "ArrowRight") return row === currentRow && column > currentColumn;
      if (event.key === "ArrowUp") return column === currentColumn && row < currentRow;
      return column === currentColumn && row > currentRow;
    })
    .sort((left, right) => {
      if (event.key === "ArrowLeft") return right.column - left.column;
      if (event.key === "ArrowRight") return left.column - right.column;
      if (event.key === "ArrowUp") return right.row - left.row;
      return left.row - right.row;
    })[0];

  if (next) {
    next.element.focus();
  }
}

function PlanStatus({ status }: Readonly<{ status: BranchSalesKpiPlanDto["status"] }>) {
  return (
    <StatusBadge tone={status === "DRAFT" ? "amber" : status === "PUBLISHED" ? "emerald" : "slate"}>
      {statusLabels[status]}
    </StatusBadge>
  );
}

function formatPublishedDate(value: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
  }).format(new Date(value));
}

function PolicyEditor({
  month,
  policy,
  reload,
}: Readonly<{
  month: string;
  policy: BranchSalesKpiPolicyDto;
  reload: () => Promise<void>;
}>) {
  const [selectedId, setSelectedId] = useState(policy.versions[0]?.id ?? "");
  const selected =
    policy.versions.find((version) => version.id === selectedId) ?? policy.versions[0];
  const [configuration, setConfiguration] = useState<BranchSalesKpiPolicyConfig | null>(
    selected?.configuration ?? null,
  );
  const [notes, setNotes] = useState(selected?.notes ?? "");
  const [reason, setReason] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(`${month}-01`);
  const [effectiveTo, setEffectiveTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      await task();
      setReason("");
    } catch (taskError) {
      setError(
        taskError instanceof Error ? taskError.message : "Không thể cập nhật công thức KPI.",
      );
    } finally {
      setBusy(false);
    }
  };

  const choose = (version: BranchSalesKpiPolicyVersionDto) => {
    setSelectedId(version.id);
    setConfiguration(version.configuration);
    setNotes(version.notes ?? "");
    setDirty(false);
    setMessage(null);
    setError(null);
  };

  const updateGrowthBand = (
    index: number,
    patch: Partial<BranchSalesKpiPolicyConfig["growthBands"][number]>,
  ) => {
    if (!configuration) return;
    setConfiguration({
      ...configuration,
      growthBands: configuration.growthBands.map((band, position) =>
        position === index ? { ...band, ...patch } : band,
      ),
    });
    setDirty(true);
  };

  const updateGradeBand = (
    index: number,
    patch: Partial<BranchSalesKpiPolicyConfig["gradeBands"][number]>,
  ) => {
    if (!configuration) return;
    setConfiguration({
      ...configuration,
      gradeBands: configuration.gradeBands.map((band, position) =>
        position === index ? { ...band, ...patch } : band,
      ),
    });
    setDirty(true);
  };

  return (
    <details className="border-y border-slate-200 py-3">
      <summary className="cursor-pointer py-1 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600">
        Công thức và xếp loại (nâng cao)
      </summary>
      <div className="pt-3">
        <p className="text-sm leading-6 text-slate-600">
          Công thức đã áp dụng không sửa trực tiếp. Muốn thay đổi, hãy tạo bản nháp, sửa rồi áp
          dụng.
        </p>

        <div className="mt-4 grid gap-4 lg:grid-cols-[18rem_1fr]">
          <div>
            <label className="grid gap-1 text-sm font-medium text-slate-700">
              Phiên bản
              <select
                className={inputClassName}
                disabled={busy}
                value={selected?.id ?? ""}
                onChange={(event) => {
                  const version = policy.versions.find((item) => item.id === event.target.value);
                  if (version) choose(version);
                }}
              >
                {policy.versions.map((version) => (
                  <option key={version.id} value={version.id}>
                    Bản {version.versionNo} ({policyStatusLabels[version.status].toLowerCase()})
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-3 grid gap-1 text-sm font-medium text-slate-700">
              <span>
                Lý do thao tác <span className="text-rose-700">(bắt buộc)</span>
              </span>
              <textarea
                className={inputClassName}
                disabled={busy}
                maxLength={500}
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                disabled={busy || dirty || !reason.trim()}
                onClick={() =>
                  void run(async () => {
                    const created = await kpiApi<BranchSalesKpiPolicyVersionDto>(
                      "/api/branch-sales-kpi/policy/drafts",
                      {
                        method: "POST",
                        body: JSON.stringify({ cloneFromVersionId: null, notes: null, reason }),
                      },
                    );
                    await reload();
                    setSelectedId(created.id);
                    setMessage("Đã tạo bản nháp công thức.");
                  })
                }
                type="button"
                variant="secondary"
              >
                Tạo bản nháp trống
              </Button>
              <Button
                disabled={busy || dirty || !selected || !reason.trim()}
                onClick={() =>
                  void run(async () => {
                    if (!selected) return;
                    const created = await kpiApi<BranchSalesKpiPolicyVersionDto>(
                      "/api/branch-sales-kpi/policy/drafts",
                      {
                        method: "POST",
                        body: JSON.stringify({
                          cloneFromVersionId: selected.id,
                          notes: selected.notes,
                          reason,
                        }),
                      },
                    );
                    await reload();
                    setSelectedId(created.id);
                    setMessage("Đã tạo bản nháp từ bản này.");
                  })
                }
                type="button"
                variant="secondary"
              >
                Tạo bản nháp từ bản này
              </Button>
            </div>
          </div>

          {selected && configuration ? (
            <div className="min-w-0 space-y-5">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <StatusBadge tone={selected.status === "DRAFT" ? "amber" : "emerald"}>
                  {policyStatusLabels[selected.status]}
                </StatusBadge>
                <span>
                  {selected.effectiveFrom
                    ? `từ ${displayDate(selected.effectiveFrom)}`
                    : "chưa áp dụng"}
                  {selected.effectiveTo ? ` đến trước ${displayDate(selected.effectiveTo)}` : ""}
                </span>
              </div>

              <section aria-labelledby="growth-bands-heading">
                <h3 className="font-semibold" id="growth-bands-heading">
                  Mức tăng theo tỷ lệ hoàn thành
                </h3>
                <div className="mt-2 max-w-full overflow-x-auto">
                  <table className="attendance-table attendance-table-roomy min-w-[760px] text-left text-sm">
                    <caption className="sr-only">
                      Cấu hình mức tăng KPI theo tỷ lệ hoàn thành
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Mã</th>
                        <th scope="col">Từ tỷ lệ</th>
                        <th scope="col">Cách tính</th>
                        <th scope="col">Tỷ lệ tăng</th>
                      </tr>
                    </thead>
                    <tbody>
                      {configuration.growthBands.map((band, index) => (
                        <tr key={`${band.code}-${index}`}>
                          <th className="text-left font-normal" scope="row">
                            <input
                              aria-label={`Mã mức tăng dòng ${index + 1}`}
                              className={inputClassName}
                              disabled={busy || selected.status !== "DRAFT"}
                              value={band.code}
                              onChange={(event) =>
                                updateGrowthBand(index, { code: event.target.value })
                              }
                            />
                          </th>
                          <td>
                            <div className="flex items-center gap-2">
                              <input
                                aria-label={`Ngưỡng mức tăng dòng ${index + 1}`}
                                className={inputClassName}
                                disabled={busy || selected.status !== "DRAFT"}
                                min={0}
                                step={1}
                                type="number"
                                value={band.minCompletionBps}
                                onChange={(event) =>
                                  updateGrowthBand(index, {
                                    minCompletionBps: Number(event.target.value),
                                  })
                                }
                              />
                              <span className="whitespace-nowrap text-slate-500">
                                {formatBasisPoints(band.minCompletionBps)}
                              </span>
                            </div>
                          </td>
                          <td>
                            <select
                              aria-label={`Cách tính mức tăng dòng ${index + 1}`}
                              className={inputClassName}
                              disabled={busy || selected.status !== "DRAFT"}
                              value={band.behavior}
                              onChange={(event) =>
                                updateGrowthBand(index, {
                                  behavior: event.target.value as typeof band.behavior,
                                })
                              }
                            >
                              <option value="KEEP_PREVIOUS_TARGET">Giữ KPI kỳ trước</option>
                              <option value="ACTUAL_PLUS_PREVIOUS_TARGET_RATE">
                                Thực đạt + tỷ lệ KPI kỳ trước
                              </option>
                            </select>
                          </td>
                          <td>
                            <div className="flex items-center gap-2">
                              <input
                                aria-label={`Tỷ lệ tăng dòng ${index + 1}`}
                                className={inputClassName}
                                disabled={busy || selected.status !== "DRAFT"}
                                min={0}
                                step={1}
                                type="number"
                                value={band.increaseBps}
                                onChange={(event) =>
                                  updateGrowthBand(index, {
                                    increaseBps: Number(event.target.value),
                                  })
                                }
                              />
                              <span className="whitespace-nowrap text-slate-500">
                                {formatBasisPoints(band.increaseBps)}
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section aria-labelledby="grade-bands-heading">
                <h3 className="font-semibold" id="grade-bands-heading">
                  Thang xếp loại
                </h3>
                <div className="mt-2 max-w-full overflow-x-auto">
                  <table className="attendance-table attendance-table-roomy min-w-[680px] text-left text-sm">
                    <caption className="sr-only">Cấu hình thang xếp loại KPI</caption>
                    <thead>
                      <tr>
                        <th scope="col">Mã</th>
                        <th scope="col">Tên</th>
                        <th scope="col">Từ tỷ lệ</th>
                        <th scope="col">Thứ tự</th>
                      </tr>
                    </thead>
                    <tbody>
                      {configuration.gradeBands.map((band, index) => (
                        <tr key={`${band.code}-${index}`}>
                          <th className="text-left font-semibold" scope="row">
                            {band.code}
                          </th>
                          <td>
                            <input
                              aria-label={`Tên xếp loại ${band.code}`}
                              className={inputClassName}
                              disabled={busy || selected.status !== "DRAFT"}
                              value={band.name}
                              onChange={(event) =>
                                updateGradeBand(index, { name: event.target.value })
                              }
                            />
                          </td>
                          <td>
                            <div className="flex items-center gap-2">
                              <input
                                aria-label={`Ngưỡng xếp loại ${band.code}`}
                                className={inputClassName}
                                disabled={busy || selected.status !== "DRAFT"}
                                min={0}
                                step={1}
                                type="number"
                                value={band.minCompletionBps}
                                onChange={(event) =>
                                  updateGradeBand(index, {
                                    minCompletionBps: Number(event.target.value),
                                  })
                                }
                              />
                              <span className="whitespace-nowrap text-slate-500">
                                {formatBasisPoints(band.minCompletionBps)}
                              </span>
                            </div>
                          </td>
                          <td>
                            <input
                              aria-label={`Thứ tự xếp loại ${band.code}`}
                              className={inputClassName}
                              disabled={busy || selected.status !== "DRAFT"}
                              min={0}
                              step={1}
                              type="number"
                              value={band.displayOrder}
                              onChange={(event) =>
                                updateGradeBand(index, { displayOrder: Number(event.target.value) })
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <div className="grid gap-3">
                <label className="grid gap-1 text-sm font-medium text-slate-700">
                  Ghi chú
                  <textarea
                    className={inputClassName}
                    disabled={busy || selected.status !== "DRAFT"}
                    rows={2}
                    value={notes}
                    onChange={(event) => {
                      setNotes(event.target.value);
                      setDirty(true);
                    }}
                  />
                </label>
              </div>

              {selected.status === "DRAFT" ? (
                <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">
                  <label className="grid gap-1 text-sm font-medium">
                    Áp dụng từ ngày
                    <input
                      className={inputClassName}
                      disabled={busy}
                      type="date"
                      value={effectiveFrom}
                      onChange={(event) => setEffectiveFrom(event.target.value)}
                    />
                  </label>
                  <label className="grid gap-1 text-sm font-medium">
                    Đến trước ngày (không bắt buộc)
                    <input
                      className={inputClassName}
                      disabled={busy}
                      type="date"
                      value={effectiveTo}
                      onChange={(event) => setEffectiveTo(event.target.value)}
                    />
                  </label>
                  <Button
                    disabled={busy || !reason.trim()}
                    onClick={() =>
                      void run(async () => {
                        await kpiApi<BranchSalesKpiPolicyVersionDto>(
                          `/api/branch-sales-kpi/policy/versions/${encodeURIComponent(selected.id)}`,
                          {
                            method: "PATCH",
                            body: JSON.stringify({
                              configuration,
                              notes: notes.trim() || null,
                              rowVersion: selected.rowVersion,
                              reason,
                            }),
                          },
                        );
                        setDirty(false);
                        await reload();
                        setMessage("Đã lưu bản nháp công thức.");
                      })
                    }
                    type="button"
                    variant="secondary"
                  >
                    Lưu bản nháp
                  </Button>
                  <Button
                    disabled={busy || dirty || !reason.trim() || !effectiveFrom}
                    onClick={() => {
                      if (!window.confirm("Áp dụng công thức này từ ngày đã chọn?")) return;
                      void run(async () => {
                        await kpiApi<BranchSalesKpiPolicyVersionDto>(
                          `/api/branch-sales-kpi/policy/versions/${encodeURIComponent(selected.id)}/publish`,
                          {
                            method: "POST",
                            body: JSON.stringify({
                              effectiveFrom,
                              effectiveTo: effectiveTo || null,
                              rowVersion: selected.rowVersion,
                              reason,
                            }),
                          },
                        );
                        await reload();
                        setMessage("Đã áp dụng công thức.");
                      });
                    }}
                    type="button"
                  >
                    Áp dụng công thức
                  </Button>
                  {dirty ? (
                    <p className="basis-full text-sm font-medium text-amber-800" role="status">
                      Có thay đổi chưa lưu. Hãy lưu bản nháp trước khi áp dụng.
                    </p>
                  ) : null}
                </div>
              ) : selected.status === "ACTIVE" || selected.status === "SCHEDULED" ? (
                <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">
                  <label className="grid gap-1 text-sm font-medium">
                    Ngừng áp dụng từ ngày
                    <input
                      className={inputClassName}
                      disabled={busy}
                      type="date"
                      value={effectiveTo}
                      onChange={(event) => setEffectiveTo(event.target.value)}
                    />
                  </label>
                  <Button
                    disabled={busy || !reason.trim() || !effectiveTo}
                    onClick={() =>
                      void run(async () => {
                        await kpiApi<BranchSalesKpiPolicyVersionDto>(
                          `/api/branch-sales-kpi/policy/versions/${encodeURIComponent(selected.id)}/retire`,
                          {
                            method: "POST",
                            body: JSON.stringify({
                              effectiveTo,
                              rowVersion: selected.rowVersion,
                              reason,
                            }),
                          },
                        );
                        await reload();
                        setMessage("Đã ngừng áp dụng công thức.");
                      })
                    }
                    type="button"
                    variant="outline-danger"
                  >
                    Ngừng áp dụng
                  </Button>
                </div>
              ) : null}
              {busy ? (
                <p aria-live="polite" className="text-sm text-slate-600" role="status">
                  Đang lưu…
                </p>
              ) : null}
              {message ? (
                <p aria-live="polite" className="text-sm text-brand-700">
                  {message}
                </p>
              ) : null}
              {error ? <ErrorNotice message={error} /> : null}
            </div>
          ) : (
            <EmptyNotice>Chưa có công thức. Nhập lý do rồi tạo bản nháp đầu tiên.</EmptyNotice>
          )}
        </div>
      </div>
    </details>
  );
}

export function BranchSalesKpiSettingsWorkspace() {
  const [month, setMonth] = useState(currentBusinessMonth);
  const [plans, setPlans] = useState<readonly BranchSalesKpiPlanDto[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [policy, setPolicy] = useState<BranchSalesKpiPolicyDto | null>(null);
  const [drafts, setDrafts] = useState<TargetDrafts>({});
  const [companyTargetAmount, setCompanyTargetAmount] = useState("");
  const [reason, setReason] = useState("");
  const [actualOverrides, setActualOverrides] = useState<
    Readonly<Record<string, Readonly<{ amount: string; reason: string }>>>
  >({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [planDirty, setPlanDirty] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saved" | "error" | "conflict">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const loadSequence = useRef(0);
  useUnsavedChangesGuard(planDirty, "KPI đang nhập chưa được lưu. Rời trang và bỏ các thay đổi?");

  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId) ?? plans[0] ?? null;
  const editable = selectedPlan?.status === "DRAFT";

  const loadPolicy = useCallback(async () => {
    const data = await kpiApi<BranchSalesKpiPolicyDto>("/api/branch-sales-kpi/policy");
    setPolicy(data);
  }, []);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    setLoadError(null);
    try {
      const [nextPlans, nextPolicy] = await Promise.all([
        kpiApi<readonly BranchSalesKpiPlanDto[]>(
          `/api/branch-sales-kpi/plans?month=${encodeURIComponent(month)}`,
        ),
        kpiApi<BranchSalesKpiPolicyDto>("/api/branch-sales-kpi/policy"),
      ]);
      if (sequence !== loadSequence.current) return;
      setPlans(nextPlans);
      setPolicy(nextPolicy);
      const nextSelected = nextPlans[0] ?? null;
      setSelectedPlanId(nextSelected?.id ?? "");
      setDrafts(draftsFromPlan(nextSelected));
      setCompanyTargetAmount(nextSelected?.companyTargetAmount ?? "");
      setActualOverrides({});
      setPlanDirty(false);
      setMutationError(null);
    } catch (loadError) {
      if (sequence === loadSequence.current) {
        setLoadError(
          loadError instanceof Error ? loadError.message : "Không thể tải thiết lập KPI.",
        );
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  const changeMonth = (nextMonth: string) => {
    if (nextMonth === month) return;
    if (
      planDirty &&
      !window.confirm("Bạn có thay đổi KPI chưa lưu. Đổi tháng và bỏ các thay đổi này?")
    ) {
      return;
    }
    setReason("");
    setSaveState("idle");
    setMessage(null);
    setMutationError(null);
    setMonth(nextMonth);
  };

  const switchPlan = (planId: string) => {
    if (planId === selectedPlanId) return;
    if (
      planDirty &&
      !window.confirm("Bạn có thay đổi KPI chưa lưu. Đổi bản KPI và bỏ các thay đổi này?")
    ) {
      return;
    }
    const plan = plans.find((item) => item.id === planId) ?? null;
    setSelectedPlanId(planId);
    setDrafts(draftsFromPlan(plan));
    setCompanyTargetAmount(plan?.companyTargetAmount ?? "");
    setActualOverrides({});
    setPlanDirty(false);
    setSaveState("idle");
    setMessage(null);
    setMutationError(null);
  };

  const updateDraft = (targetId: string, patch: Partial<TargetDraft>) => {
    setDrafts((current) => ({
      ...current,
      [targetId]: {
        ...(current[targetId] ?? {
          responsibleManagerStaffId: "",
          manualBaseline: false,
          baselinePreviousTargetAmount: "",
          baselinePreviousActualAmount: "",
          baselineReason: "",
          directorOverrideAmount: "",
          directorOverrideReason: "",
        }),
        ...patch,
      },
    }));
    setPlanDirty(true);
    setSaveState("idle");
  };

  const runMutation = async (
    task: () => Promise<string>,
    options: Readonly<{ clearReasonOnSuccess?: boolean }> = {},
  ) => {
    setSaving(true);
    setSaveState("idle");
    setMessage(null);
    setMutationError(null);
    try {
      const success = await task();
      setSaveState("saved");
      setMessage(success);
      if (options.clearReasonOnSuccess) setReason("");
      await load();
    } catch (taskError) {
      setSaveState(
        taskError instanceof KpiApiError && taskError.status === 409 ? "conflict" : "error",
      );
      setMutationError(
        taskError instanceof Error ? taskError.message : "Không thể cập nhật kế hoạch KPI.",
      );
    } finally {
      setSaving(false);
    }
  };

  const savePlan = async () => {
    if (!selectedPlan) return null;
    const targets = selectedPlan.targets.map((target) => {
      const draft = drafts[target.id] ?? draftFromTarget(target);
      return {
        branchId: target.branch.id,
        responsibleManagerStaffId: draft.responsibleManagerStaffId || null,
        baselinePreviousTargetAmount:
          draft.manualBaseline && draft.baselinePreviousTargetAmount
            ? draft.baselinePreviousTargetAmount
            : null,
        baselinePreviousActualAmount:
          draft.manualBaseline && draft.baselinePreviousActualAmount
            ? draft.baselinePreviousActualAmount
            : null,
        baselineReason: draft.manualBaseline ? draft.baselineReason.trim() || null : null,
        directorOverrideAmount: draft.directorOverrideAmount || null,
        directorOverrideReason: draft.directorOverrideAmount
          ? draft.directorOverrideReason.trim() || reason.trim() || null
          : null,
      };
    });
    const targetAmounts = selectedPlan.targets.map((target) =>
      finalTargetAmountFromDraft(target, drafts[target.id] ?? draftFromTarget(target)),
    );
    const automaticCompanyTargetAmount = targetAmounts.every((amount): amount is string =>
      Boolean(amount),
    )
      ? targetAmounts.reduce((total, amount) => total + BigInt(amount), 0n).toString()
      : null;
    return kpiApi<BranchSalesKpiPlanDto>(
      `/api/branch-sales-kpi/plans/${encodeURIComponent(selectedPlan.id)}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          version: selectedPlan.version,
          companyTargetAmount: companyTargetAmount || automaticCompanyTargetAmount,
          targets,
          reason,
        }),
      },
    );
  };

  const planPreview = useMemo(() => {
    if (!selectedPlan) {
      return {
        allocationDifferenceAmount: null,
        allocationStatus: "INCOMPLETE" as const,
        companyTargetAmount: null,
        totalFinalTargetAmount: null,
      };
    }
    const targetAmounts = selectedPlan.targets.map((target) =>
      finalTargetAmountFromDraft(target, drafts[target.id] ?? draftFromTarget(target)),
    );
    const total = targetAmounts.every((amount): amount is string => Boolean(amount))
      ? targetAmounts.reduce((sum, amount) => sum + BigInt(amount), 0n)
      : null;
    const companyTarget = companyTargetAmount
      ? BigInt(companyTargetAmount)
      : total === null
        ? null
        : total;
    const difference = total !== null && companyTarget !== null ? total - companyTarget : null;
    const allocationStatus: BranchSalesKpiPlanDto["allocationStatus"] =
      difference === null
        ? "INCOMPLETE"
        : difference < 0n
          ? "BELOW"
          : difference > 0n
            ? "ABOVE"
            : "EQUAL";
    return {
      allocationDifferenceAmount: difference?.toString() ?? null,
      allocationStatus,
      companyTargetAmount: companyTarget?.toString() ?? null,
      totalFinalTargetAmount: total?.toString() ?? null,
    };
  }, [companyTargetAmount, drafts, selectedPlan]);
  const effectiveRule = useMemo(() => {
    const firstDay = `${month}-01`;
    return (
      policy?.versions.find(
        (version) =>
          version.status !== "DRAFT" &&
          version.effectiveFrom !== null &&
          version.effectiveFrom <= firstDay &&
          (version.effectiveTo === null || version.effectiveTo > firstDay),
      ) ?? null
    );
  }, [month, policy]);
  const requiresRebase = Boolean(
    editable &&
      selectedPlan &&
      (effectiveRule?.id !== selectedPlan.ruleVersion.id ||
        (selectedPlan.revision === 1 &&
          (selectedPlan.revenueUnit !== selectedPlan.currentRevenueUnit ||
            selectedPlan.revenueScale !== selectedPlan.currentRevenueScale))),
  );

  return (
    <div className="space-y-8">
      <section className="min-w-0">
        <PageToolbar
          actions={
            selectedPlan ? (
              <>
                {selectedPlan.publishedAt ? (
                  <span className="text-sm text-slate-600">
                    Đã giao ngày {formatPublishedDate(selectedPlan.publishedAt)}
                  </span>
                ) : null}
                <PlanStatus status={selectedPlan.status} />
              </>
            ) : null
          }
          title="Thiết lập KPI cơ sở"
        >
          <MonthPicker disabled={saving} value={month} onChange={changeMonth} />
          {plans.length > 1 && selectedPlan ? (
            <FilterField className="basis-full md:max-w-64" label="Bản KPI">
              <select
                disabled={saving}
                value={selectedPlan.id}
                onChange={(event) => switchPlan(event.target.value)}
              >
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    Bản {plan.revision} ({statusLabels[plan.status].toLowerCase()})
                  </option>
                ))}
              </select>
            </FilterField>
          ) : null}
        </PageToolbar>

        {loading ? (
          <div className="mt-5">
            <LoadingNotice>Đang tải kế hoạch KPI…</LoadingNotice>
          </div>
        ) : null}
        {loadError ? (
          <div className="mt-5 space-y-3">
            <ErrorNotice message={loadError} />
            <Button
              disabled={loading}
              onClick={() => void load()}
              type="button"
              variant="secondary"
            >
              Tải lại
            </Button>
          </div>
        ) : null}

        {!loading && !loadError && !selectedPlan ? (
          <div className="mt-5 space-y-4">
            <EmptyNotice>
              Chưa có kế hoạch cho {formatMonth(month)}. Có thể giao vào bất kỳ ngày nào trong
              tháng, miễn là có công thức KPI áp dụng từ ngày đầu tháng.
            </EmptyNotice>
            <label className="grid max-w-2xl gap-1 text-sm font-medium text-slate-700">
              <span>
                Lý do giao KPI <span className="text-rose-700">(bắt buộc)</span>
              </span>
              <textarea
                className={inputClassName}
                disabled={saving}
                maxLength={500}
                rows={2}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <Button
              disabled={saving || !reason.trim()}
              onClick={() =>
                void runMutation(async () => {
                  await kpiApi<BranchSalesKpiPlanDto>("/api/branch-sales-kpi/plans", {
                    method: "POST",
                    body: JSON.stringify({ month, reason }),
                  });
                  return "Đã tạo kế hoạch KPI bản nháp.";
                })
              }
              type="button"
            >
              {saving ? "Đang tạo…" : "Bắt đầu nhập KPI"}
            </Button>
          </div>
        ) : null}

        {!loading && !loadError && selectedPlan ? (
          <>
            {editable ? (
              <p
                className="mt-4 max-w-4xl text-sm leading-6 text-slate-600"
                id="manual-kpi-entry-description"
              >
                Nhập KPI cho từng cơ sở rồi bấm Lưu và giao KPI. Có thể giao vào bất kỳ ngày nào
                trong tháng. Ghi chú riêng để trống thì dùng lý do chung.
              </p>
            ) : null}

            <div className="mt-2 max-w-full overflow-x-auto">
              <table
                aria-describedby="kpi-grid-keyboard-help"
                className="attendance-table attendance-table-roomy min-w-[1040px] text-left text-sm"
              >
                <caption className="sr-only">Bảng giao KPI tháng theo cơ sở</caption>
                <thead>
                  <tr>
                    <th className="!left-0 !z-30 min-w-56" scope="col">
                      Cơ sở
                    </th>
                    <th className="min-w-56" scope="col">
                      Quản lý phụ trách
                    </th>
                    <th className="min-w-48" scope="col">
                      KPI tháng này
                    </th>
                    <th className="min-w-64" scope="col">
                      Ghi chú riêng
                      <span className="ml-1 font-normal">(không bắt buộc)</span>
                    </th>
                    <th className="text-right" scope="col">
                      KPI cuối cùng
                    </th>
                    <th scope="col">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedPlan.targets.map((target, rowIndex) => {
                    const draft = drafts[target.id] ?? draftFromTarget(target);
                    const displayedStatus = draft.directorOverrideAmount
                      ? ("OVERRIDDEN" as const)
                      : target.directorOverrideAmount
                        ? target.formulaTargetAmount
                          ? ("READY" as const)
                          : ("MISSING_BASELINE" as const)
                        : target.status;
                    return (
                      <tr key={target.id}>
                        <th
                          className="sticky left-0 z-10 bg-white text-left font-semibold"
                          scope="row"
                        >
                          <span className="block">{target.branch.code}</span>
                          <span className="block font-normal text-slate-500">
                            {target.branch.name}
                          </span>
                        </th>
                        <td>
                          <select
                            aria-label={`Quản lý chịu trách nhiệm ${target.branch.name}`}
                            className={inputClassName}
                            data-kpi-col="0"
                            data-kpi-input
                            data-kpi-row={rowIndex}
                            disabled={!editable || saving}
                            onKeyDown={moveKpiGridFocus}
                            value={draft.responsibleManagerStaffId}
                            onChange={(event) =>
                              updateDraft(target.id, {
                                responsibleManagerStaffId: event.target.value,
                              })
                            }
                          >
                            <option value="">Chọn quản lý</option>
                            {target.managerCandidates.map((manager) => (
                              <option key={manager.id} value={manager.id}>
                                {manager.staffCode} — {manager.fullName}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <IntegerInput
                            aria-describedby={editable ? "manual-kpi-entry-description" : undefined}
                            aria-label={`KPI tháng này ${target.branch.name}`}
                            className={`${inputClassName} text-right`}
                            data-kpi-col="1"
                            data-kpi-input
                            data-kpi-row={rowIndex}
                            disabled={!editable || saving}
                            onKeyDown={moveKpiGridFocus}
                            placeholder="Nhập KPI"
                            value={draft.directorOverrideAmount}
                            onValueChange={(next) =>
                              updateDraft(target.id, {
                                directorOverrideAmount: amountOrEmpty(next),
                              })
                            }
                          />
                        </td>
                        <td>
                          <textarea
                            aria-describedby={editable ? "manual-kpi-entry-description" : undefined}
                            aria-label={`Ghi chú riêng ${target.branch.name}`}
                            className={inputClassName}
                            data-kpi-col="2"
                            data-kpi-input
                            data-kpi-row={rowIndex}
                            disabled={!editable || saving}
                            maxLength={500}
                            onKeyDown={moveKpiGridFocus}
                            placeholder="Để trống dùng lý do chung"
                            rows={2}
                            value={draft.directorOverrideReason}
                            onChange={(event) =>
                              updateDraft(target.id, { directorOverrideReason: event.target.value })
                            }
                          />
                        </td>
                        <td className="text-right font-semibold">
                          {formatRevenue(
                            finalTargetAmountFromDraft(target, draft),
                            selectedPlan.revenueUnit,
                          )}
                        </td>
                        <td>
                          <StatusBadge
                            tone={
                              displayedStatus === "MISSING_BASELINE"
                                ? "rose"
                                : displayedStatus === "OVERRIDDEN"
                                  ? "sky"
                                  : "emerald"
                            }
                          >
                            {targetStatusLabels[displayedStatus]}
                          </StatusBadge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500" id="kpi-grid-keyboard-help">
              Dùng Tab hoặc Alt + phím mũi tên để chuyển ô.
            </p>

            <details className="mt-5 border-t border-slate-200 py-3">
              <summary className="cursor-pointer py-1 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600">
                Chi tiết công thức và phân bổ
              </summary>
              <div className="space-y-5 pt-3">
                <StatStrip
                  className=""
                  items={[
                    {
                      label: "KPI TikTok toàn công ty",
                      value: formatRevenue(
                        planPreview.companyTargetAmount,
                        selectedPlan.revenueUnit,
                      ),
                    },
                    {
                      label: "Tổng KPI cơ sở",
                      value: formatRevenue(
                        planPreview.totalFinalTargetAmount,
                        selectedPlan.revenueUnit,
                      ),
                    },
                    {
                      label: "Chênh lệch",
                      value: formatRevenue(
                        planPreview.allocationDifferenceAmount,
                        selectedPlan.revenueUnit,
                      ),
                    },
                    {
                      label: "Phân bổ",
                      value: allocationLabels[planPreview.allocationStatus],
                      hint: "Chênh lệch chỉ để nhắc, vẫn giao được KPI.",
                    },
                  ]}
                />

                {editable ? (
                  <div className="grid gap-3 lg:grid-cols-[minmax(0,32rem)_auto] lg:items-end">
                    <label className="grid gap-1 text-sm font-medium text-slate-700">
                      KPI TikTok toàn công ty
                      <IntegerInput
                        className={inputClassName}
                        placeholder="Để trống để dùng tổng KPI cơ sở"
                        disabled={saving}
                        value={companyTargetAmount}
                        onValueChange={(next) => {
                          setCompanyTargetAmount(amountOrEmpty(next));
                          setPlanDirty(true);
                          setSaveState("idle");
                        }}
                      />
                    </label>
                    <Button
                      disabled={saving || !reason.trim()}
                      onClick={() => {
                        if (
                          planDirty &&
                          !window.confirm(
                            "Lấy lại số sẽ bỏ các thay đổi chưa lưu trên màn hình. Tiếp tục?",
                          )
                        ) {
                          return;
                        }
                        void runMutation(async () => {
                          await kpiApi<BranchSalesKpiPlanDto>("/api/branch-sales-kpi/plans", {
                            method: "POST",
                            body: JSON.stringify({ month, reason }),
                          });
                          return requiresRebase
                            ? "Đã cập nhật bản nháp theo công thức và đơn vị hiện tại."
                            : "Đã lấy số kỳ trước vừa chốt.";
                        });
                      }}
                      type="button"
                      variant="secondary"
                    >
                      {requiresRebase ? "Cập nhật theo công thức mới" : "Lấy số kỳ trước"}
                    </Button>
                  </div>
                ) : null}

                <div className="max-w-full overflow-x-auto">
                  <table className="attendance-table attendance-table-roomy min-w-[1320px] text-left text-sm">
                    <caption className="sr-only">
                      Chi tiết số kỳ trước và công thức KPI theo cơ sở
                    </caption>
                    <thead>
                      <tr>
                        <th className="!left-0 !z-30 min-w-56" scope="col">
                          Cơ sở
                        </th>
                        <th className="min-w-44 text-right" scope="col">
                          KPI kỳ trước
                        </th>
                        <th className="min-w-44 text-right" scope="col">
                          Thực đạt kỳ trước
                        </th>
                        <th className="min-w-64" scope="col">
                          Lý do nhập tay
                        </th>
                        <th className="text-right" scope="col">
                          % hoàn thành
                        </th>
                        <th className="text-right" scope="col">
                          Mức tăng
                        </th>
                        <th className="text-right" scope="col">
                          KPI công thức
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedPlan.targets.map((target, rowIndex) => {
                        const draft = drafts[target.id] ?? draftFromTarget(target);
                        const editingManualBaseline =
                          target.status === "MISSING_BASELINE" || draft.manualBaseline;
                        return (
                          <tr key={target.id}>
                            <th
                              className="sticky left-0 z-10 bg-white text-left font-semibold"
                              scope="row"
                            >
                              <span className="block">{target.branch.code}</span>
                              <span className="block font-normal text-slate-500">
                                {target.branch.name}
                              </span>
                              {target.sourceType === "MANUAL_BASELINE" ? (
                                <span className="mt-2 block text-xs font-medium text-amber-700">
                                  Số kỳ trước nhập tay
                                </span>
                              ) : null}
                              {editable && target.sourceType === "PREVIOUS_RESULT" ? (
                                <label className="mt-2 flex items-start gap-2 text-xs font-medium text-brand-800">
                                  <input
                                    checked={draft.manualBaseline}
                                    className="mt-0.5"
                                    disabled={saving}
                                    type="checkbox"
                                    onChange={(event) => {
                                      const manualBaseline = event.target.checked;
                                      updateDraft(target.id, {
                                        manualBaseline,
                                        baselinePreviousTargetAmount: manualBaseline
                                          ? (target.previousTargetAmount ?? "")
                                          : "",
                                        baselinePreviousActualAmount: manualBaseline
                                          ? (target.previousActualAmount ?? "")
                                          : "",
                                        baselineReason: "",
                                      });
                                    }}
                                  />
                                  Nhập tay số kỳ trước
                                </label>
                              ) : null}
                            </th>
                            <td className="text-right">
                              {editingManualBaseline && editable ? (
                                <IntegerInput
                                  aria-label={`KPI kỳ trước ${target.branch.name}`}
                                  className={`${inputClassName} text-right`}
                                  data-kpi-col="0"
                                  data-kpi-input
                                  data-kpi-row={rowIndex}
                                  disabled={saving}
                                  onKeyDown={moveKpiGridFocus}
                                  value={draft.baselinePreviousTargetAmount}
                                  onValueChange={(next) =>
                                    updateDraft(target.id, {
                                      baselinePreviousTargetAmount: amountOrEmpty(next),
                                    })
                                  }
                                />
                              ) : (
                                formatRevenue(target.previousTargetAmount, selectedPlan.revenueUnit)
                              )}
                            </td>
                            <td className="text-right">
                              {editingManualBaseline && editable ? (
                                <IntegerInput
                                  aria-label={`Doanh số kỳ trước ${target.branch.name}`}
                                  className={`${inputClassName} text-right`}
                                  data-kpi-col="1"
                                  data-kpi-input
                                  data-kpi-row={rowIndex}
                                  disabled={saving}
                                  onKeyDown={moveKpiGridFocus}
                                  value={draft.baselinePreviousActualAmount}
                                  onValueChange={(next) =>
                                    updateDraft(target.id, {
                                      baselinePreviousActualAmount: amountOrEmpty(next),
                                    })
                                  }
                                />
                              ) : (
                                formatRevenue(target.previousActualAmount, selectedPlan.revenueUnit)
                              )}
                            </td>
                            <td>
                              {editingManualBaseline && editable ? (
                                <textarea
                                  aria-label={`Lý do nhập số kỳ trước ${target.branch.name}`}
                                  className={inputClassName}
                                  data-kpi-col="2"
                                  data-kpi-input
                                  data-kpi-row={rowIndex}
                                  disabled={saving}
                                  maxLength={500}
                                  onKeyDown={moveKpiGridFocus}
                                  placeholder="Lý do nhập tay"
                                  rows={2}
                                  value={draft.baselineReason}
                                  onChange={(event) =>
                                    updateDraft(target.id, { baselineReason: event.target.value })
                                  }
                                />
                              ) : (
                                (target.baselineReason ?? "Tự động từ kết quả đã chốt")
                              )}
                            </td>
                            <td className="text-right">
                              {formatBasisPoints(target.completionBps)}
                            </td>
                            <td className="text-right">
                              {target.growthRateBps === null
                                ? "–"
                                : `${formatBasisPoints(target.growthRateBps)} (${target.growthBandCode ?? "–"})`}
                            </td>
                            <td className="text-right font-medium">
                              {formatRevenue(target.formulaTargetAmount, selectedPlan.revenueUnit)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-slate-500">
                  Phần này không bắt buộc khi đã nhập KPI trực tiếp ở bảng trên.
                </p>
              </div>
            </details>

            {selectedPlan.status === "PUBLISHED" && !selectedPlan.resultsClosed ? (
              <details className="mt-5 border-y border-slate-200 py-3">
                <summary className="cursor-pointer font-semibold">
                  Sửa doanh số thực đạt trước khi chốt (không bắt buộc)
                </summary>
                <p className="mt-2 text-sm text-slate-600">
                  Để trống thì dùng tổng doanh số Live. Số nhập tay phải có lý do và không đổi bảng
                  chấm công.
                </p>
                <div className="mt-3 overflow-x-auto">
                  <table className="attendance-table attendance-table-roomy min-w-[760px] text-left text-sm">
                    <caption className="sr-only">
                      Điều chỉnh doanh số thực tế theo cơ sở trước khi chốt kết quả
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Cơ sở</th>
                        <th scope="col">Thực đạt nhập tay</th>
                        <th scope="col">Lý do</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedPlan.targets.map((target) => {
                        const override = actualOverrides[target.branch.id] ?? {
                          amount: "",
                          reason: "",
                        };
                        return (
                          <tr key={target.id}>
                            <th className="text-left font-medium" scope="row">
                              {target.branch.code} — {target.branch.name}
                            </th>
                            <td>
                              <IntegerInput
                                aria-label={`Thực đạt nhập tay ${target.branch.name}`}
                                className={inputClassName}
                                disabled={saving}
                                value={override.amount}
                                onValueChange={(next) =>
                                  setActualOverrides((current) => ({
                                    ...current,
                                    [target.branch.id]: {
                                      ...override,
                                      amount: amountOrEmpty(next),
                                    },
                                  }))
                                }
                              />
                            </td>
                            <td>
                              <input
                                aria-label={`Lý do nhập tay ${target.branch.name}`}
                                className={inputClassName}
                                disabled={saving}
                                value={override.reason}
                                onChange={(event) =>
                                  setActualOverrides((current) => ({
                                    ...current,
                                    [target.branch.id]: { ...override, reason: event.target.value },
                                  }))
                                }
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            ) : null}

            <div
              className={`sticky bottom-0 z-30 -mx-4 mt-6 border-y px-4 py-3 sm:-mx-7 sm:px-7 ${
                planDirty ? "border-[#d9b93f] bg-[#fff3c9]" : "border-slate-200 bg-white"
              }`}
            >
              <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-end">
                <label className="grid gap-1 text-sm font-medium text-slate-700">
                  <span>
                    {editable ? "Lý do giao KPI" : "Lý do thao tác"}{" "}
                    <span className="text-rose-700">(bắt buộc)</span>
                  </span>
                  <textarea
                    className={inputClassName}
                    disabled={saving}
                    maxLength={500}
                    rows={1}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  {editable ? (
                    <>
                      <Button
                        disabled={saving || !reason.trim()}
                        onClick={() =>
                          void runMutation(async () => {
                            await savePlan();
                            return "Đã lưu bản nháp KPI.";
                          })
                        }
                        type="button"
                        variant="secondary"
                      >
                        {saving ? "Đang lưu…" : "Lưu nháp"}
                      </Button>
                      <Button
                        disabled={saving || requiresRebase || !reason.trim()}
                        onClick={() => {
                          if (
                            !window.confirm(
                              `Lưu và giao KPI ${formatMonth(month)} cho toàn bộ cơ sở? Dữ liệu đã giao sẽ không thể sửa trực tiếp.`,
                            )
                          )
                            return;
                          void runMutation(
                            async () => {
                              const shouldSave = planDirty || !selectedPlan.companyTargetAmount;
                              const planToPublish = shouldSave ? await savePlan() : selectedPlan;
                              if (!planToPublish) {
                                throw new Error("Không tìm thấy bản nháp KPI để giao.");
                              }
                              try {
                                await kpiApi<BranchSalesKpiPlanDto>(
                                  `/api/branch-sales-kpi/plans/${encodeURIComponent(planToPublish.id)}/publish`,
                                  {
                                    method: "POST",
                                    body: JSON.stringify({
                                      version: planToPublish.version,
                                      reason,
                                    }),
                                  },
                                );
                              } catch (publishError) {
                                if (shouldSave) {
                                  await load();
                                  const detail =
                                    publishError instanceof Error
                                      ? publishError.message
                                      : "Không thể giao KPI.";
                                  throw new Error(`Đã lưu nháp nhưng chưa giao KPI. ${detail}`);
                                }
                                throw publishError;
                              }
                              return "Đã lưu và giao KPI cho các cơ sở.";
                            },
                            { clearReasonOnSuccess: true },
                          );
                        }}
                        type="button"
                      >
                        {saving ? "Đang giao…" : "Lưu và giao KPI"}
                      </Button>
                      {requiresRebase ? (
                        <p className="basis-full text-sm font-medium text-amber-800" role="status">
                          Công thức hoặc đơn vị doanh số đã đổi. Mở phần chi tiết và bấm Cập nhật
                          theo công thức mới trước khi giao.
                        </p>
                      ) : null}
                    </>
                  ) : selectedPlan.status === "PUBLISHED" ? (
                    <>
                      <Button
                        disabled={saving || !reason.trim()}
                        onClick={() => {
                          if (
                            !window.confirm(
                              "Tạo bản sửa KPI mới? KPI đã giao vẫn được giữ nguyên cho tới khi bản sửa được giao.",
                            )
                          )
                            return;
                          void runMutation(async () => {
                            await kpiApi<BranchSalesKpiPlanDto>("/api/branch-sales-kpi/plans", {
                              method: "POST",
                              body: JSON.stringify({ month, reason }),
                            });
                            return "Đã tạo bản sửa KPI mới.";
                          });
                        }}
                        type="button"
                        variant="secondary"
                      >
                        Sửa KPI
                      </Button>
                      {selectedPlan.resultsClosed ? (
                        <StatusBadge tone="emerald">Kết quả đã chốt</StatusBadge>
                      ) : (
                        <Button
                          disabled={saving || !reason.trim()}
                          onClick={() => {
                            if (
                              !window.confirm(
                                "Chốt kết quả tháng từ doanh số hiện tại? Kết quả đã chốt không đổi khi chấm công thay đổi.",
                              )
                            )
                              return;
                            void runMutation(async () => {
                              await kpiApi<unknown>(
                                `/api/branch-sales-kpi/plans/${encodeURIComponent(selectedPlan.id)}/close`,
                                {
                                  method: "POST",
                                  body: JSON.stringify({
                                    version: selectedPlan.version,
                                    reason,
                                    actualOverrides: selectedPlan.targets.flatMap((target) => {
                                      const override = actualOverrides[target.branch.id];
                                      return override?.amount
                                        ? [
                                            {
                                              branchId: target.branch.id,
                                              amount: override.amount,
                                              reason: override.reason.trim() || null,
                                            },
                                          ]
                                        : [];
                                    }),
                                  }),
                                },
                              );
                              return "Đã chốt kết quả KPI tháng.";
                            });
                          }}
                          type="button"
                          variant="secondary"
                        >
                          Chốt kết quả tháng
                        </Button>
                      )}
                    </>
                  ) : null}
                </div>
              </div>
              <div aria-live="polite" className="mt-1 text-sm empty:hidden">
                {planDirty && !saving && saveState === "idle" ? (
                  <span className="font-medium">Chưa lưu thay đổi.</span>
                ) : null}
                {saving ? <span className="text-slate-600">Đang xử lý thay đổi…</span> : null}
                {!saving && saveState === "saved" && message ? (
                  <span className="text-brand-700">{message}</span>
                ) : null}
                {!saving && saveState === "conflict" ? (
                  <div className="flex flex-wrap items-center gap-3 text-amber-800">
                    <span>
                      Dữ liệu đã được người khác cập nhật. Hãy tải lại trước khi lưu tiếp.
                    </span>
                    <Button
                      onClick={() => {
                        setSaveState("idle");
                        setMessage(null);
                        void load();
                      }}
                      type="button"
                      variant="secondary"
                    >
                      Tải lại từ máy chủ
                    </Button>
                  </div>
                ) : null}
                {!saving && saveState === "error" && mutationError ? (
                  <span className="text-rose-700" role="alert">
                    {mutationError}
                  </span>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
      </section>

      {policy ? (
        <PolicyEditor
          key={`${month}:${policy.versions
            .map((version) => `${version.id}:${version.rowVersion}`)
            .join("|")}`}
          month={month}
          policy={policy}
          reload={loadPolicy}
        />
      ) : null}
    </div>
  );
}
