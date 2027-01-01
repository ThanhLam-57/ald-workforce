"use client";

import type { AutomaticPenaltyConditionDto, SimpleRulesDto } from "@ald/contracts";
import { Button } from "@ald/ui";
import { useCallback, useEffect, useMemo, useState } from "react";

import { IntegerInput } from "./integer-input";
import { ErrorNote, PageToolbar, SaveBar, TabBar } from "./page-ui";
import { useUnsavedChangesGuard } from "./use-unsaved-changes-guard";

type ApiPayload = Readonly<{
  data?: unknown;
  error?: Readonly<{ message?: unknown }>;
}>;

type RewardRow = Readonly<{
  key: string;
  thresholdAmount: string;
  rewardAmount: string;
}>;

type MonthlyLevelRow = Readonly<{
  key: string;
  code?: string;
  name: string;
  monthlyCoinThreshold: string;
  attendanceBonus: string;
  achievementBonus: string;
  retainLevelBonus: string;
  jumpLevelBonus: string;
}>;

type PenaltyRow = Readonly<{
  key: string;
  code?: string;
  name: string;
  description: string;
  defaultAmount: string;
  reminderCount: number;
  countingWindow: "CALENDAR_MONTH" | "LIFETIME";
  displayColor: string;
  isActive: boolean;
  automaticCondition: AutomaticPenaltyConditionDto;
}>;

type RuleBranchOption = Readonly<{
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}>;

const statusText = {
  EMPTY: "Chưa có quy định",
  ACTIVE: "Đang áp dụng",
  SCHEDULED: "Đã lên lịch",
  RETIRED: "Đã ngừng",
} as const;

function localKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

function today(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date());
}

function displayDate(value: string | null): string {
  if (!value) return "—";
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function formatAmount(value: string): string {
  if (!/^\d+$/.test(value)) return "0";
  return new Intl.NumberFormat("vi-VN").format(BigInt(value));
}

function minutesToTime(value: number): string {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function timeToMinutes(value: string): number | null {
  const match = /^(\d{2}):([0-5]\d)$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 47) return null;
  return hours * 60 + minutes;
}

function basisPointsToPercent(value: number): string {
  const whole = Math.trunc(value / 100);
  const fraction = String(value % 100)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

function percentToBasisPoints(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  const match = /^(100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)$/.exec(normalized);
  if (!match) return null;
  const [whole = "0", fraction = ""] = normalized.split(".");
  const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return basisPoints <= 10_000 ? basisPoints : null;
}

function errorMessage(payload: ApiPayload, fallback: string): string {
  return typeof payload.error?.message === "string" ? payload.error.message : fallback;
}

type RuleTab = "reward" | "monthly" | "penalty" | "salary";

const ruleTabs = [
  { id: "salary", label: "Quy định lương" },
  { id: "reward", label: "Thưởng theo xu" },
  { id: "monthly", label: "Thưởng tháng & cấp bậc" },
  { id: "penalty", label: "Phạt vi phạm" },
] as const;

const monthlyColumns = [
  ["monthlyCoinThreshold", "Mốc xu tháng", "xu"],
  ["attendanceBonus", "Thưởng chuyên cần", "đ"],
  ["achievementBonus", "Thưởng thành tựu", "đ"],
  ["retainLevelBonus", "Thưởng duy trì bậc", "đ"],
  ["jumpLevelBonus", "Thưởng nhảy bậc", "đ"],
] as const;

function monthlyRowsFrom(data: SimpleRulesDto): readonly MonthlyLevelRow[] {
  return data.monthlyLevel.levels.map((level) => ({
    key: `monthly-${level.code}`,
    code: level.code,
    name: level.name,
    monthlyCoinThreshold: level.monthlyCoinThreshold,
    attendanceBonus: level.attendanceBonus,
    achievementBonus: level.achievementBonus,
    retainLevelBonus: level.retainLevelBonus,
    jumpLevelBonus: level.jumpLevelBonus,
  }));
}

function salaryFormFrom({ salary }: SimpleRulesDto) {
  return {
    date: salary.effectiveFrom ?? today(),
    standardDaysOff:
      salary.standardDaysOffPerMonth === null ? "" : String(salary.standardDaysOffPerMonth),
    probationSalaryRate: basisPointsToPercent(salary.probationSalaryRateBps),
    standardDailyMinutes:
      salary.standardDailyMinutes === null ? "" : String(salary.standardDailyMinutes),
    overtimeMultiplier:
      salary.overtimeMultiplierBps === null ? "" : String(salary.overtimeMultiplierBps / 10_000),
    roundingUnit: salary.roundingUnit ?? ("" as const),
    roundingMode: salary.roundingMode ?? ("" as const),
  };
}

/** So nội dung trong ô với bản đã lưu; khóa dòng chỉ dùng cho React nên bỏ qua. */
function signature(value: unknown): string {
  return JSON.stringify(value, (name, item: unknown) => (name === "key" ? undefined : item));
}

function RuleStatus({
  effectiveFrom,
  emptyHint,
  status,
}: Readonly<{
  effectiveFrom: string | null;
  emptyHint: string;
  status: keyof typeof statusText;
}>) {
  return (
    <p className="text-[0.9375rem] text-slate-600">
      <span
        className={`mr-2 rounded-full px-3 py-1 text-[0.8125rem] font-semibold ${
          status === "EMPTY" ? "bg-amber-100 text-amber-900" : "bg-brand-100 text-brand-800"
        }`}
      >
        {statusText[status]}
      </span>
      {effectiveFrom ? `từ ${displayDate(effectiveFrom)}` : emptyHint}
    </p>
  );
}

export function SimpleRulesWorkspace({
  canEdit,
  branches,
}: Readonly<{ canEdit: boolean; branches: readonly RuleBranchOption[] }>) {
  const [activeTab, setActiveTab] = useState<RuleTab>("monthly");
  const [rules, setRules] = useState<SimpleRulesDto | null>(null);
  const [rewardRows, setRewardRows] = useState<readonly RewardRow[]>([]);
  const [monthlyRows, setMonthlyRows] = useState<readonly MonthlyLevelRow[]>([]);
  const [penaltyRows, setPenaltyRows] = useState<readonly PenaltyRow[]>([]);
  const [rewardDate, setRewardDate] = useState(today);
  const [monthlyDate, setMonthlyDate] = useState(today);
  const [attendanceRequiredDays, setAttendanceRequiredDays] = useState("26");
  const [penaltyDate, setPenaltyDate] = useState(today);
  const [salaryDate, setSalaryDate] = useState(today);
  const [standardDaysOff, setStandardDaysOff] = useState("");
  const [probationSalaryRate, setProbationSalaryRate] = useState("85");
  const [standardDailyMinutes, setStandardDailyMinutes] = useState("");
  const [overtimeMultiplier, setOvertimeMultiplier] = useState("");
  const [roundingUnit, setRoundingUnit] = useState<"" | 1 | 10 | 100 | 1_000>("");
  const [roundingMode, setRoundingMode] = useState<
    "" | "HALF_UP" | "HALF_EVEN" | "FLOOR" | "CEILING"
  >("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Sau khi lưu một mục chỉ nạp lại mục đó, để không mất phần đang sửa ở mục khác. */
  const applyRules = useCallback((data: SimpleRulesDto, scope: RuleTab | null) => {
    if (!scope || scope === "reward") {
      setRewardRows(
        data.reward.tiers.map((tier, index) => ({
          key: `reward-${tier.thresholdAmount}-${index}`,
          ...tier,
        })),
      );
      setRewardDate(data.reward.effectiveFrom ?? today());
    }
    if (!scope || scope === "monthly") {
      setMonthlyRows(monthlyRowsFrom(data));
      setMonthlyDate(data.monthlyLevel.effectiveFrom ?? today());
      setAttendanceRequiredDays(String(data.monthlyLevel.attendanceRequiredDays));
    }
    if (!scope || scope === "penalty") {
      setPenaltyRows(data.penalty.items.map((item) => ({ key: `penalty-${item.code}`, ...item })));
      setPenaltyDate(data.penalty.effectiveFrom ?? today());
    }
    if (!scope || scope === "salary") {
      const salary = salaryFormFrom(data);
      setSalaryDate(salary.date);
      setStandardDaysOff(salary.standardDaysOff);
      setProbationSalaryRate(salary.probationSalaryRate);
      setStandardDailyMinutes(salary.standardDailyMinutes);
      setOvertimeMultiplier(salary.overtimeMultiplier);
      setRoundingUnit(salary.roundingUnit);
      setRoundingMode(salary.roundingMode);
    }
  }, []);

  const loadRules = useCallback(
    async (scope: RuleTab | null = null) => {
      if (!scope) setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/rules/simple", { cache: "no-store" });
        const payload = (await response.json()) as ApiPayload;
        if (!response.ok) throw new Error(errorMessage(payload, "Không thể tải quy định."));
        const data = payload.data as SimpleRulesDto;
        setRules(data);
        applyRules(data, scope);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Không thể tải quy định.");
      } finally {
        setLoading(false);
      }
    },
    [applyRules],
  );

  useEffect(() => {
    const timeoutId = window.setTimeout(() => void loadRules(), 0);
    return () => window.clearTimeout(timeoutId);
  }, [loadRules]);

  const rewardPreview = useMemo(
    () =>
      [...rewardRows]
        .filter((row) => /^\d+$/.test(row.thresholdAmount) && /^\d+$/.test(row.rewardAmount))
        .sort((left, right) => Number(left.thresholdAmount) - Number(right.thresholdAmount)),
    [rewardRows],
  );

  function updateReward(key: string, patch: Partial<RewardRow>) {
    setRewardRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
    setMessage(null);
  }

  function updatePenalty(key: string, patch: Partial<PenaltyRow>) {
    setPenaltyRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
    setMessage(null);
  }

  function updateMonthlyLevel(key: string, patch: Partial<MonthlyLevelRow>) {
    setMonthlyRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
    setMessage(null);
  }

  function moveMonthlyLevel(index: number, direction: -1 | 1) {
    setMonthlyRows((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
    setMessage(null);
  }

  async function applyRewardRules() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/rules/simple/rewards", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          effectiveFrom: rewardDate,
          tiers: rewardRows.map(({ thresholdAmount, rewardAmount }) => ({
            thresholdAmount,
            rewardAmount,
          })),
        }),
      });
      const payload = (await response.json()) as ApiPayload;
      if (!response.ok) throw new Error(errorMessage(payload, "Không thể áp dụng bảng thưởng."));
      setMessage(`Đã lưu bảng thưởng và áp dụng từ ${displayDate(rewardDate)}.`);
      await loadRules("reward");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Không thể áp dụng bảng thưởng.");
    } finally {
      setSaving(false);
    }
  }

  async function applyPenaltyRules() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/rules/simple/penalties", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          effectiveFrom: penaltyDate,
          items: penaltyRows.map((row) => ({
            ...(row.code ? { code: row.code } : {}),
            name: row.name,
            description: row.description,
            defaultAmount: row.defaultAmount,
            reminderCount: row.reminderCount,
            countingWindow: row.countingWindow,
            displayColor: row.displayColor,
            isActive: row.isActive,
            automaticCondition: row.automaticCondition,
          })),
        }),
      });
      const payload = (await response.json()) as ApiPayload;
      if (!response.ok) throw new Error(errorMessage(payload, "Không thể áp dụng bảng phạt."));
      setMessage(`Đã lưu bảng phạt và áp dụng từ ${displayDate(penaltyDate)}.`);
      await loadRules("penalty");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Không thể áp dụng bảng phạt.");
    } finally {
      setSaving(false);
    }
  }

  async function applyMonthlyLevelRules() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/rules/simple/monthly-levels", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          effectiveFrom: monthlyDate,
          attendanceRequiredDays: Number(attendanceRequiredDays),
          levels: monthlyRows.map((row) => ({
            ...(row.code ? { code: row.code } : {}),
            name: row.name,
            monthlyCoinThreshold: row.monthlyCoinThreshold,
            attendanceBonus: row.attendanceBonus,
            achievementBonus: row.achievementBonus,
            retainLevelBonus: row.retainLevelBonus,
            jumpLevelBonus: row.jumpLevelBonus,
          })),
        }),
      });
      const payload = (await response.json()) as ApiPayload;
      if (!response.ok) {
        throw new Error(errorMessage(payload, "Không thể áp dụng bảng thưởng tháng."));
      }
      setMessage(`Đã lưu bảng thưởng tháng và áp dụng từ ${displayDate(monthlyDate)}.`);
      await loadRules("monthly");
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Không thể áp dụng bảng thưởng tháng.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function applySalaryRules() {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const multiplier = Number(overtimeMultiplier);
      const probationSalaryRateBps = percentToBasisPoints(probationSalaryRate);
      if (
        standardDaysOff === "" ||
        probationSalaryRateBps === null ||
        standardDailyMinutes === "" ||
        overtimeMultiplier === "" ||
        roundingUnit === "" ||
        roundingMode === "" ||
        !Number.isFinite(multiplier) ||
        multiplier < 0
      ) {
        throw new Error("Hãy nhập đầy đủ và kiểm tra các thông số quy định lương.");
      }
      const response = await fetch("/api/rules/simple/salary", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          effectiveFrom: salaryDate,
          standardDaysOffPerMonth: Number(standardDaysOff),
          probationSalaryRateBps,
          standardDailyMinutes: Number(standardDailyMinutes),
          overtimeMultiplierBps: Math.round(multiplier * 10_000),
          roundingUnit,
          roundingMode,
        }),
      });
      const payload = (await response.json()) as ApiPayload;
      if (!response.ok) throw new Error(errorMessage(payload, "Không thể áp dụng quy định lương."));
      setMessage(`Đã lưu quy định lương và áp dụng từ ${displayDate(salaryDate)}.`);
      await loadRules("salary");
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Không thể áp dụng quy định lương.",
      );
    } finally {
      setSaving(false);
    }
  }

  const dirtyTabs = useMemo(() => {
    const dirty = new Set<RuleTab>();
    if (!rules || !canEdit) return dirty;
    const compare = (tab: RuleTab, current: unknown, saved: unknown) => {
      if (signature(current) !== signature(saved)) dirty.add(tab);
    };
    compare(
      "reward",
      [rewardDate, rewardRows.map((row) => [row.thresholdAmount, row.rewardAmount])],
      [
        rules.reward.effectiveFrom ?? today(),
        rules.reward.tiers.map((tier) => [tier.thresholdAmount, tier.rewardAmount]),
      ],
    );
    compare(
      "monthly",
      [monthlyDate, attendanceRequiredDays, monthlyRows],
      [
        rules.monthlyLevel.effectiveFrom ?? today(),
        String(rules.monthlyLevel.attendanceRequiredDays),
        monthlyRowsFrom(rules),
      ],
    );
    compare(
      "penalty",
      [penaltyDate, penaltyRows.map((row) => ({ ...row, key: "" }))],
      [
        rules.penalty.effectiveFrom ?? today(),
        rules.penalty.items.map((item) => ({ key: "", ...item })),
      ],
    );
    compare(
      "salary",
      {
        date: salaryDate,
        standardDaysOff,
        probationSalaryRate,
        standardDailyMinutes,
        overtimeMultiplier,
        roundingUnit,
        roundingMode,
      },
      salaryFormFrom(rules),
    );
    return dirty;
  }, [
    attendanceRequiredDays,
    canEdit,
    monthlyDate,
    monthlyRows,
    overtimeMultiplier,
    penaltyDate,
    penaltyRows,
    probationSalaryRate,
    rewardDate,
    rewardRows,
    roundingMode,
    roundingUnit,
    rules,
    salaryDate,
    standardDailyMinutes,
    standardDaysOff,
  ]);
  useUnsavedChangesGuard(
    dirtyTabs.size > 0,
    "Quy định đang sửa chưa được lưu. Rời trang và bỏ các thay đổi?",
  );

  /** Thanh lưu của mục đang mở: ngày áp dụng, bỏ thay đổi và lưu. */
  function saveBar(input: {
    dateLabel: string;
    date: string;
    onDate: (value: string) => void;
    hint: string;
    invalid: boolean;
    onSave: () => Promise<void>;
    saveLabel: string;
    empty: boolean;
  }) {
    const dirty = dirtyTabs.has(activeTab);
    return (
      <SaveBar dirty={dirty} status={dirty ? `Chưa lưu. ${input.hint}` : input.hint}>
        <label className="grid gap-1 text-[0.8125rem] text-slate-600 max-sm:w-full">
          Áp dụng từ ngày
          <input
            aria-label={input.dateLabel}
            className="h-11"
            onChange={(event) => input.onDate(event.target.value)}
            type="date"
            value={input.date}
          />
        </label>
        {dirty && rules ? (
          <Button
            className="min-h-11"
            disabled={saving}
            onClick={() => applyRules(rules, activeTab)}
            type="button"
            variant="secondary"
          >
            Bỏ thay đổi
          </Button>
        ) : null}
        <Button
          className="min-h-11"
          disabled={saving || input.invalid || (!dirty && !input.empty)}
          onClick={() => void input.onSave()}
          type="button"
        >
          {saving ? "Đang lưu…" : input.saveLabel}
        </Button>
      </SaveBar>
    );
  }

  if (loading) {
    return (
      <section className="min-w-0">
        <PageToolbar title="Thưởng, phạt & lương" />
        <p className="mt-6 text-[0.9375rem] text-slate-600">Đang tải quy định…</p>
      </section>
    );
  }

  if (!rules) {
    return (
      <section className="min-w-0">
        <PageToolbar title="Thưởng, phạt & lương" />
        <ErrorNote>
          {error ?? "Không thể tải quy định."}
          <button className="ml-2 underline" onClick={() => void loadRules()} type="button">
            Thử lại
          </button>
        </ErrorNote>
      </section>
    );
  }

  return (
    <section className="min-w-0">
      <PageToolbar
        actions={
          canEdit ? null : (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[0.8125rem] font-semibold text-slate-600">
              Chỉ xem
            </span>
          )
        }
        title="Thưởng, phạt & lương"
      />
      <TabBar
        active={activeTab}
        label="Chọn nhóm quy định"
        onChange={(tab) => {
          setActiveTab(tab);
          setError(null);
          setMessage(null);
        }}
        options={ruleTabs.map((tab) =>
          dirtyTabs.has(tab.id) ? { ...tab, label: `${tab.label} (chưa lưu)` } : tab,
        )}
      />

      {message ? (
        <p
          className="mt-4 break-words rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800 [overflow-wrap:anywhere]"
          role="status"
        >
          {message}
        </p>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {activeTab === "reward" ? (
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <RuleStatus
              effectiveFrom={rules.reward.effectiveFrom}
              emptyHint="Nhập mốc đầu tiên để bắt đầu."
              status={rules.reward.status}
            />
            {canEdit ? (
              <Button
                onClick={() => {
                  const latest = rewardRows.reduce(
                    (maximum, row) =>
                      /^\d+$/.test(row.thresholdAmount)
                        ? Math.max(maximum, Number(row.thresholdAmount))
                        : maximum,
                    5_000,
                  );
                  setRewardRows((current) => [
                    ...current,
                    {
                      key: localKey(),
                      thresholdAmount: String(latest + 5_000),
                      rewardAmount: "0",
                    },
                  ]);
                }}
                type="button"
                variant="secondary"
              >
                Thêm mốc thưởng
              </Button>
            ) : null}
          </div>

          <div className="mt-3 max-w-3xl overflow-x-auto">
            <table className="attendance-table min-w-[32rem] text-[0.9375rem]">
              <thead>
                <tr>
                  <th className="w-12 text-center">STT</th>
                  <th className="text-left">Đạt từ (xu)</th>
                  <th className="text-left">Thưởng mỗi ngày (đ)</th>
                  {canEdit ? (
                    <th className="w-20 text-right">
                      <span className="sr-only">Xóa</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {rewardRows.length === 0 ? (
                  <tr>
                    <td className="!py-6 text-center text-slate-500" colSpan={canEdit ? 4 : 3}>
                      {canEdit
                        ? "Chưa có mốc thưởng. Bấm “Thêm mốc thưởng” để nhập."
                        : "Chưa có mốc thưởng đang áp dụng."}
                    </td>
                  </tr>
                ) : (
                  rewardRows.map((row, index) => (
                    <tr key={row.key}>
                      <td className="text-center text-slate-500">{index + 1}</td>
                      <td>
                        <IntegerInput
                          aria-label={`Mốc xu ${index + 1}`}
                          disabled={!canEdit}
                          onValueChange={(nextValue) =>
                            updateReward(row.key, { thresholdAmount: nextValue })
                          }
                          value={row.thresholdAmount}
                        />
                      </td>
                      <td>
                        <IntegerInput
                          aria-label={`Tiền thưởng ${index + 1}`}
                          disabled={!canEdit}
                          onValueChange={(nextValue) =>
                            updateReward(row.key, { rewardAmount: nextValue })
                          }
                          value={row.rewardAmount}
                        />
                      </td>
                      {canEdit ? (
                        <td className="text-right">
                          <button
                            aria-label={`Xóa mốc ${index + 1}`}
                            className="text-rose-700 underline underline-offset-4"
                            onClick={() =>
                              setRewardRows((current) =>
                                current.filter((candidate) => candidate.key !== row.key),
                              )
                            }
                            type="button"
                          >
                            Xóa
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {rewardPreview.length > 0 ? (
            <p className="mt-3 text-sm text-slate-600">
              Cách tính: hệ thống lấy <strong>mốc cao nhất nhân viên đạt được trong ngày</strong>.
              Dưới {formatAmount(rewardPreview[0]!.thresholdAmount)} xu thì thưởng 0đ.
            </p>
          ) : null}

          {canEdit
            ? saveBar({
                dateLabel: "Ngày áp dụng thưởng",
                date: rewardDate,
                onDate: setRewardDate,
                hint: "Có thể chọn ngày đã qua. Bản lưu mới thay cho quy định hiện tại.",
                invalid: rewardRows.length === 0,
                onSave: applyRewardRules,
                saveLabel: "Lưu & áp dụng bảng thưởng",
                empty: rules.reward.status === "EMPTY",
              })
            : null}
        </div>
      ) : activeTab === "monthly" ? (
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <RuleStatus
              effectiveFrom={rules.monthlyLevel.effectiveFrom}
              emptyHint="Thêm bậc đầu tiên để bắt đầu."
              status={rules.monthlyLevel.status}
            />
            {canEdit ? (
              <Button
                onClick={() =>
                  setMonthlyRows((current) => [
                    ...current,
                    {
                      key: localKey(),
                      name: "",
                      monthlyCoinThreshold: "0",
                      attendanceBonus: "0",
                      achievementBonus: "0",
                      retainLevelBonus: "0",
                      jumpLevelBonus: "0",
                    },
                  ])
                }
                type="button"
                variant="secondary"
              >
                Thêm bậc
              </Button>
            ) : null}
          </div>

          <div className="mt-4">
            <label className="grid max-w-lg gap-1 text-[0.9375rem]">
              Số ngày làm việc để nhận thưởng chuyên cần
              <div className="flex items-center gap-2">
                <div className="w-24">
                  <input
                    aria-label="Số ngày làm việc để nhận chuyên cần"
                    className="w-full"
                    disabled={!canEdit}
                    max="31"
                    min="1"
                    onChange={(event) => setAttendanceRequiredDays(event.target.value)}
                    step="1"
                    type="number"
                    value={attendanceRequiredDays}
                  />
                </div>
                <span>ngày trở lên</span>
              </div>
              <span className="text-sm text-slate-500">
                Đếm ngày Có mặt có số công lớn hơn 0; ngày 0,5 công vẫn tính là một ngày.
              </span>
            </label>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="attendance-table min-w-[66rem] table-fixed text-[0.9375rem]">
              <thead>
                <tr>
                  <th className="w-12 text-center">Bậc</th>
                  <th className="w-44 text-left">Tên bậc</th>
                  {monthlyColumns.map(([field, label, unit]) => (
                    <th className="text-right" key={field}>
                      {label} ({unit})
                    </th>
                  ))}
                  {canEdit ? (
                    <th className="w-36">
                      <span className="sr-only">Thao tác</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {monthlyRows.length === 0 ? (
                  <tr>
                    <td className="!py-6 text-center text-slate-500" colSpan={canEdit ? 8 : 7}>
                      {canEdit
                        ? "Chưa có bậc. Bấm “Thêm bậc” để nhập bảng thưởng tháng."
                        : "Chưa có bậc thưởng tháng đang áp dụng."}
                    </td>
                  </tr>
                ) : (
                  monthlyRows.map((row, index) => (
                    <tr key={row.key}>
                      <td className="text-center font-semibold text-slate-500">{index + 1}</td>
                      <td>
                        <input
                          aria-label={`Tên bậc ${index + 1}`}
                          disabled={!canEdit}
                          onChange={(event) =>
                            updateMonthlyLevel(row.key, { name: event.target.value })
                          }
                          placeholder="Ví dụ: Khởi Động"
                          value={row.name}
                        />
                      </td>
                      {monthlyColumns.map(([field, label]) => (
                        <td key={field}>
                          <IntegerInput
                            aria-label={`${label} bậc ${index + 1}`}
                            className="text-right"
                            disabled={!canEdit}
                            onValueChange={(nextValue) =>
                              updateMonthlyLevel(row.key, { [field]: nextValue })
                            }
                            value={row[field]}
                          />
                        </td>
                      ))}
                      {canEdit ? (
                        <td className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              aria-label={`Đưa bậc ${index + 1} lên`}
                              className="size-9 rounded border border-slate-300 disabled:opacity-30"
                              disabled={index === 0}
                              onClick={() => moveMonthlyLevel(index, -1)}
                              type="button"
                            >
                              ↑
                            </button>
                            <button
                              aria-label={`Đưa bậc ${index + 1} xuống`}
                              className="size-9 rounded border border-slate-300 disabled:opacity-30"
                              disabled={index === monthlyRows.length - 1}
                              onClick={() => moveMonthlyLevel(index, 1)}
                              type="button"
                            >
                              ↓
                            </button>
                            <button
                              aria-label={`Xóa bậc ${index + 1}`}
                              className="text-rose-700 underline underline-offset-4"
                              onClick={() =>
                                setMonthlyRows((current) =>
                                  current.filter((candidate) => candidate.key !== row.key),
                                )
                              }
                              type="button"
                            >
                              Xóa
                            </button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-3 text-sm text-slate-600">
            Bậc tháng là mốc xu cao nhất nhân viên đạt. Giữ bậc chỉ nhận thưởng duy trì; tăng bậc
            chỉ nhận thưởng nhảy bậc.
          </div>

          {canEdit
            ? saveBar({
                dateLabel: "Ngày áp dụng thưởng tháng",
                date: monthlyDate,
                onDate: setMonthlyDate,
                hint: "Có thể chọn ngày đã qua. Phiếu lương đã gửi giữ nguyên số cũ.",
                invalid:
                  monthlyRows.length === 0 ||
                  attendanceRequiredDays === "" ||
                  Number(attendanceRequiredDays) < 1 ||
                  Number(attendanceRequiredDays) > 31,
                onSave: applyMonthlyLevelRules,
                saveLabel: "Lưu & áp dụng thưởng tháng",
                empty: rules.monthlyLevel.status === "EMPTY",
              })
            : null}
        </div>
      ) : activeTab === "salary" ? (
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <RuleStatus
              effectiveFrom={rules.salary.effectiveFrom}
              emptyHint="Cần lưu trước khi tính lương."
              status={rules.salary.status}
            />
          </div>

          <div className="mt-5 grid max-w-5xl gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            <label className="grid content-start gap-1 text-[0.9375rem]">
              Số ngày nghỉ chuẩn/tháng
              <input
                aria-label="Số ngày nghỉ chuẩn mỗi tháng"
                disabled={!canEdit}
                max="30"
                min="0"
                onChange={(event) => setStandardDaysOff(event.target.value)}
                step="1"
                type="number"
                value={standardDaysOff}
              />
              <span className="text-sm text-slate-500">
                Ngày công chuẩn = số ngày của tháng − số ngày nghỉ.
              </span>
            </label>
            <label className="grid content-start gap-1 text-[0.9375rem]">
              Tỷ lệ lương thử việc
              <div className="flex items-center gap-2">
                <input
                  aria-label="Tỷ lệ lương thử việc"
                  disabled={!canEdit}
                  max="100"
                  min="0"
                  onChange={(event) => setProbationSalaryRate(event.target.value)}
                  step="0.01"
                  type="number"
                  value={probationSalaryRate}
                />
                <span className="text-slate-500">%</span>
              </div>
              <span className="text-sm text-slate-500">
                Áp dụng cho công trước ngày lên chính thức.
              </span>
            </label>
            <label className="grid content-start gap-1 text-[0.9375rem]">
              Thời gian chuẩn/ngày
              <div className="flex items-center gap-2">
                <input
                  aria-label="Số phút làm việc chuẩn mỗi ngày"
                  className="min-w-0 flex-1"
                  disabled={!canEdit}
                  max="1440"
                  min="1"
                  onChange={(event) => setStandardDailyMinutes(event.target.value)}
                  step="1"
                  type="number"
                  value={standardDailyMinutes}
                />
                <span className="text-slate-500">phút</span>
              </div>
            </label>
            <label className="grid content-start gap-1 text-[0.9375rem]">
              Hệ số tăng ca
              <div className="flex items-center gap-2">
                <input
                  aria-label="Hệ số tăng ca"
                  disabled={!canEdit}
                  min="0"
                  onChange={(event) => setOvertimeMultiplier(event.target.value)}
                  step="0.01"
                  type="number"
                  value={overtimeMultiplier}
                />
                <span className="text-slate-500">lần</span>
              </div>
            </label>
            <label className="grid content-start gap-1 text-[0.9375rem]">
              Làm tròn đến
              <select
                disabled={!canEdit}
                onChange={(event) =>
                  setRoundingUnit(
                    event.target.value === ""
                      ? ""
                      : (Number(event.target.value) as 1 | 10 | 100 | 1_000),
                  )
                }
                value={roundingUnit}
              >
                <option value="">Chọn đơn vị</option>
                <option value="1">1 đồng</option>
                <option value="10">10 đồng</option>
                <option value="100">100 đồng</option>
                <option value="1000">1.000 đồng</option>
              </select>
            </label>
            <label className="grid content-start gap-1 text-[0.9375rem]">
              Cách làm tròn
              <select
                disabled={!canEdit}
                onChange={(event) => setRoundingMode(event.target.value as typeof roundingMode)}
                value={roundingMode}
              >
                <option value="">Chọn cách làm tròn</option>
                <option value="HALF_UP">Từ 0,5 làm tròn lên</option>
                <option value="HALF_EVEN">Làm tròn số chẵn gần nhất</option>
                <option value="FLOOR">Luôn làm tròn xuống</option>
                <option value="CEILING">Luôn làm tròn lên</option>
              </select>
            </label>
          </div>

          <div className="mt-6 max-w-5xl text-sm leading-6 text-slate-600">
            <strong>Công thức:</strong> lương theo công = lương cơ bản ÷ công chuẩn × công thực tế.
            Công vượt chuẩn vẫn được tính thêm nên lương theo công có thể lớn hơn lương cơ bản. Công
            trước ngày chính thức dùng tỷ lệ thử việc; công từ ngày chính thức dùng 100%. Thưởng,
            phạt và tăng ca không bị nhân tỷ lệ thử việc.
          </div>

          {canEdit
            ? saveBar({
                dateLabel: "Ngày áp dụng quy định lương",
                date: salaryDate,
                onDate: setSalaryDate,
                hint: "Có thể chọn ngày đã qua. Mỗi tháng lương dùng quy định của tháng đó.",
                invalid:
                  standardDaysOff === "" ||
                  percentToBasisPoints(probationSalaryRate) === null ||
                  standardDailyMinutes === "" ||
                  overtimeMultiplier === "" ||
                  roundingUnit === "" ||
                  roundingMode === "",
                onSave: applySalaryRules,
                saveLabel: "Lưu & áp dụng quy định lương",
                empty: rules.salary.status === "EMPTY",
              })
            : null}
        </div>
      ) : (
        <div className="mt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <RuleStatus
              effectiveFrom={rules.penalty.effectiveFrom}
              emptyHint="Thêm loại lỗi đầu tiên để bắt đầu."
              status={rules.penalty.status}
            />
            {canEdit ? (
              <Button
                onClick={() =>
                  setPenaltyRows((current) => [
                    ...current,
                    {
                      key: localKey(),
                      name: "",
                      description: "",
                      defaultAmount: "0",
                      reminderCount: 0,
                      countingWindow: "CALENDAR_MONTH",
                      displayColor: "#EF4444",
                      isActive: true,
                      automaticCondition: { type: "MANUAL" },
                    },
                  ])
                }
                type="button"
                variant="secondary"
              >
                Thêm loại lỗi
              </Button>
            ) : null}
          </div>

          <div className="mt-4 border-t-2 border-brand-700">
            {penaltyRows.length === 0 ? (
              <div className="py-6 text-[0.9375rem] text-slate-500">
                {canEdit
                  ? "Chưa có loại lỗi. Bấm “Thêm loại lỗi” để nhập."
                  : "Chưa có loại lỗi đang áp dụng."}
              </div>
            ) : (
              penaltyRows.map((row, index) => (
                <article className="border-b border-slate-200 py-5" key={row.key}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 max-w-2xl flex-1 items-end gap-3">
                      <input
                        aria-label={`Màu lỗi ${index + 1}`}
                        className="h-11 w-12 cursor-pointer p-1"
                        disabled={!canEdit}
                        onChange={(event) =>
                          updatePenalty(row.key, { displayColor: event.target.value })
                        }
                        type="color"
                        value={row.displayColor}
                      />
                      <label className="grid min-w-0 flex-1 gap-1 text-sm">
                        Tên loại lỗi
                        <input
                          aria-label={`Tên lỗi ${index + 1}`}
                          disabled={!canEdit}
                          onChange={(event) => updatePenalty(row.key, { name: event.target.value })}
                          placeholder="Ví dụ: Đi muộn"
                          value={row.name}
                        />
                      </label>
                    </div>
                    {canEdit ? (
                      <button
                        aria-label={`Xóa loại lỗi ${index + 1}`}
                        className="text-sm text-rose-700 underline underline-offset-4"
                        onClick={() =>
                          setPenaltyRows((current) =>
                            current.filter((candidate) => candidate.key !== row.key),
                          )
                        }
                        type="button"
                      >
                        Xóa
                      </button>
                    ) : null}
                  </div>

                  <label className="mt-3 grid gap-1 text-sm">
                    Nội dung / mô tả
                    <textarea
                      aria-label={`Nội dung lỗi ${index + 1}`}
                      rows={2}
                      disabled={!canEdit}
                      onChange={(event) =>
                        updatePenalty(row.key, { description: event.target.value })
                      }
                      placeholder="Mô tả hành vi vi phạm để người chấm công dễ chọn đúng"
                      value={row.description}
                    />
                  </label>

                  <div className="mt-3 grid gap-3 md:grid-cols-4">
                    <label className="grid gap-1 text-sm">
                      Số lần nhắc miễn phạt
                      <input
                        aria-label={`Số lần nhắc ${index + 1}`}
                        disabled={!canEdit}
                        min="0"
                        onChange={(event) =>
                          updatePenalty(row.key, {
                            reminderCount: Number(event.target.value),
                          })
                        }
                        step="1"
                        type="number"
                        value={row.reminderCount}
                      />
                    </label>
                    <label className="grid gap-1 text-sm">
                      Tiền phạt mỗi lần
                      <IntegerInput
                        aria-label={`Tiền phạt ${index + 1}`}
                        disabled={!canEdit}
                        onValueChange={(nextValue) =>
                          updatePenalty(row.key, { defaultAmount: nextValue })
                        }
                        value={row.defaultAmount}
                      />
                    </label>
                    <label className="grid gap-1 text-sm">
                      Đếm số lần
                      <select
                        aria-label={`Chu kỳ đếm ${index + 1}`}
                        disabled={!canEdit}
                        onChange={(event) =>
                          updatePenalty(row.key, {
                            countingWindow: event.target.value as PenaltyRow["countingWindow"],
                          })
                        }
                        value={row.countingWindow}
                      >
                        <option value="CALENDAR_MONTH">Làm lại từ đầu mỗi tháng</option>
                        <option value="LIFETIME">Cộng dồn toàn thời gian</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2 self-end py-2.5 text-sm">
                      <input
                        checked={row.isActive}
                        disabled={!canEdit}
                        onChange={(event) =>
                          updatePenalty(row.key, { isActive: event.target.checked })
                        }
                        type="checkbox"
                      />
                      Đang sử dụng
                    </label>
                  </div>

                  <div className="mt-3">
                    <div className="grid gap-3 lg:grid-cols-4">
                      <label className="grid gap-1 text-sm">
                        Cách ghi nhận lỗi
                        <select
                          aria-label={`Cách ghi nhận lỗi ${index + 1}`}
                          disabled={!canEdit}
                          onChange={(event) => {
                            const type = event.target.value as AutomaticPenaltyConditionDto["type"];
                            updatePenalty(row.key, {
                              automaticCondition:
                                type === "CHECK_IN_LATE"
                                  ? {
                                      type,
                                      thresholdSource: "STAFF_SHIFT",
                                      scheduledStartMinutes: 9 * 60,
                                      graceMinutes: 15,
                                      branchId: null,
                                    }
                                  : type === "LIVE_DURATION_SHORT"
                                    ? {
                                        type,
                                        thresholdSource: "STAFF_SHIFT",
                                        requiredLiveMinutes: 6 * 60,
                                        graceMinutes: 15,
                                        branchId: null,
                                      }
                                    : { type: "MANUAL" },
                            });
                          }}
                          value={row.automaticCondition.type}
                        >
                          <option value="MANUAL">Ghi thủ công</option>
                          <option value="CHECK_IN_LATE">Tự động khi vào muộn</option>
                          <option value="LIVE_DURATION_SHORT">
                            Tự động khi thiếu thời lượng Live
                          </option>
                        </select>
                      </label>

                      {row.automaticCondition.type !== "MANUAL" ? (
                        <label className="grid gap-1 text-sm">
                          Nguồn giờ chuẩn
                          <select
                            aria-label={`Nguồn giờ chuẩn lỗi ${index + 1}`}
                            disabled={!canEdit}
                            onChange={(event) => {
                              const condition = row.automaticCondition;
                              if (condition.type === "MANUAL") return;
                              updatePenalty(row.key, {
                                automaticCondition: {
                                  ...condition,
                                  thresholdSource: event.target.value as
                                    | "STAFF_SHIFT"
                                    | "RULE_FIXED",
                                },
                              });
                            }}
                            value={row.automaticCondition.thresholdSource ?? "RULE_FIXED"}
                          >
                            <option value="STAFF_SHIFT">Ca của từng nhân viên</option>
                            <option value="RULE_FIXED">Giờ cố định cho mọi người</option>
                          </select>
                        </label>
                      ) : null}

                      {row.automaticCondition.type === "CHECK_IN_LATE" &&
                      (row.automaticCondition.thresholdSource ?? "RULE_FIXED") === "RULE_FIXED" ? (
                        <label className="grid gap-1 text-sm">
                          Giờ bắt đầu ca
                          <input
                            aria-label={`Giờ bắt đầu ca ${index + 1}`}
                            disabled={!canEdit}
                            onChange={(event) => {
                              const condition = row.automaticCondition;
                              if (condition.type !== "CHECK_IN_LATE") return;
                              const minutes = timeToMinutes(event.target.value);
                              if (minutes === null || minutes > 1_439) return;
                              updatePenalty(row.key, {
                                automaticCondition: {
                                  ...condition,
                                  scheduledStartMinutes: minutes,
                                },
                              });
                            }}
                            type="time"
                            value={minutesToTime(
                              row.automaticCondition.scheduledStartMinutes ?? 9 * 60,
                            )}
                          />
                        </label>
                      ) : null}

                      {row.automaticCondition.type === "LIVE_DURATION_SHORT" &&
                      (row.automaticCondition.thresholdSource ?? "RULE_FIXED") === "RULE_FIXED" ? (
                        <label className="grid gap-1 text-sm">
                          Thời lượng Live tiêu chuẩn
                          <input
                            aria-label={`Thời lượng Live tiêu chuẩn ${index + 1}`}
                            disabled={!canEdit}
                            onChange={(event) => {
                              const condition = row.automaticCondition;
                              if (condition.type !== "LIVE_DURATION_SHORT") return;
                              const minutes = timeToMinutes(event.target.value);
                              if (minutes === null || minutes < 1) return;
                              updatePenalty(row.key, {
                                automaticCondition: {
                                  ...condition,
                                  requiredLiveMinutes: minutes,
                                  graceMinutes: Math.min(condition.graceMinutes, minutes),
                                },
                              });
                            }}
                            step="60"
                            type="time"
                            value={minutesToTime(
                              row.automaticCondition.requiredLiveMinutes ?? 6 * 60,
                            )}
                          />
                        </label>
                      ) : null}

                      {row.automaticCondition.type !== "MANUAL" ? (
                        <>
                          <label className="grid gap-1 text-sm">
                            Số phút du di
                            <input
                              aria-label={`Số phút du di ${index + 1}`}
                              disabled={!canEdit}
                              max={
                                row.automaticCondition.type === "LIVE_DURATION_SHORT"
                                  ? (row.automaticCondition.requiredLiveMinutes ?? 720)
                                  : 720
                              }
                              min="0"
                              onChange={(event) => {
                                const condition = row.automaticCondition;
                                if (condition.type === "MANUAL") return;
                                const value = Number(event.target.value);
                                if (!Number.isInteger(value)) return;
                                updatePenalty(row.key, {
                                  automaticCondition: {
                                    ...condition,
                                    graceMinutes: Math.max(0, value),
                                  },
                                });
                              }}
                              step="1"
                              type="number"
                              value={row.automaticCondition.graceMinutes}
                            />
                          </label>
                          <label className="grid gap-1 text-sm">
                            Cơ sở áp dụng
                            <select
                              aria-label={`Cơ sở áp dụng lỗi ${index + 1}`}
                              disabled={!canEdit}
                              onChange={(event) => {
                                const condition = row.automaticCondition;
                                if (condition.type === "MANUAL") return;
                                updatePenalty(row.key, {
                                  automaticCondition: {
                                    ...condition,
                                    branchId: event.target.value || null,
                                  },
                                });
                              }}
                              value={row.automaticCondition.branchId ?? ""}
                            >
                              <option value="">Toàn công ty</option>
                              {branches.map((branch) => (
                                <option key={branch.id} value={branch.id}>
                                  {branch.code} — {branch.name}
                                  {branch.isActive ? "" : " (đã ngừng)"}
                                </option>
                              ))}
                            </select>
                          </label>
                        </>
                      ) : null}
                    </div>

                    {row.automaticCondition.type === "CHECK_IN_LATE" ? (
                      <p className="mt-3 break-words text-sm text-slate-600 [overflow-wrap:anywhere]">
                        {(row.automaticCondition.thresholdSource ?? "RULE_FIXED") === "STAFF_SHIFT"
                          ? "Giờ bắt đầu lấy từ ca hiệu lực của từng nhân viên"
                          : `Ca bắt đầu ${minutesToTime(
                              row.automaticCondition.scheduledStartMinutes ?? 9 * 60,
                            )}`}
                        , du di {row.automaticCondition.graceMinutes} phút. Vào đến{" "}
                        {(row.automaticCondition.thresholdSource ?? "RULE_FIXED") ===
                        "RULE_FIXED" ? (
                          <strong>
                            {minutesToTime(
                              (row.automaticCondition.scheduledStartMinutes ?? 9 * 60) +
                                row.automaticCondition.graceMinutes,
                            )}
                          </strong>
                        ) : (
                          "giờ bắt đầu ca cộng số phút du di"
                        )}{" "}
                        không bị phạt; sau mốc này sẽ tự động tính lỗi.
                      </p>
                    ) : row.automaticCondition.type === "LIVE_DURATION_SHORT" ? (
                      <p className="mt-3 break-words text-sm text-slate-600 [overflow-wrap:anywhere]">
                        Yêu cầu Live{" "}
                        {(row.automaticCondition.thresholdSource ?? "RULE_FIXED") ===
                        "STAFF_SHIFT" ? (
                          "lấy từ ca hiệu lực của từng nhân viên"
                        ) : (
                          <strong>
                            {minutesToTime(row.automaticCondition.requiredLiveMinutes ?? 6 * 60)}
                          </strong>
                        )}
                        , du di {row.automaticCondition.graceMinutes} phút. Live từ{" "}
                        {(row.automaticCondition.thresholdSource ?? "RULE_FIXED") ===
                        "RULE_FIXED" ? (
                          <strong>
                            {minutesToTime(
                              Math.max(
                                0,
                                (row.automaticCondition.requiredLiveMinutes ?? 6 * 60) -
                                  row.automaticCondition.graceMinutes,
                              ),
                            )}
                          </strong>
                        ) : (
                          "thời lượng ca trừ số phút du di"
                        )}{" "}
                        được tính là đạt; thấp hơn sẽ tự động tính lỗi.
                      </p>
                    ) : (
                      <p className="mt-3 text-sm text-slate-600">
                        Quản lý chọn loại lỗi này thủ công trong hồ sơ chấm công.
                      </p>
                    )}
                  </div>

                  <p className="mt-3 text-[0.9375rem] font-semibold">
                    {row.reminderCount > 0
                      ? `Lần 1–${row.reminderCount}: chỉ nhắc nhở. Từ lần ${row.reminderCount + 1}: phạt ${formatAmount(row.defaultAmount)} đ mỗi lần.`
                      : `Phạt ${formatAmount(row.defaultAmount)} đ ngay từ lần đầu.`}
                  </p>
                </article>
              ))
            )}
          </div>

          {canEdit
            ? saveBar({
                dateLabel: "Ngày áp dụng phạt",
                date: penaltyDate,
                onDate: setPenaltyDate,
                hint: "Có thể chọn ngày đã qua. Bản lưu mới thay cho quy định hiện tại.",
                invalid: penaltyRows.length === 0,
                onSave: applyPenaltyRules,
                saveLabel: "Lưu & áp dụng bảng phạt",
                empty: rules.penalty.status === "EMPTY",
              })
            : null}
        </div>
      )}
    </section>
  );
}
