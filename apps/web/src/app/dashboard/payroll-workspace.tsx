"use client";

import type {
  PayrollDailyRowDto,
  PayrollExportJobDto,
  PayrollPeriodDto,
  PayrollWorksheetValues,
} from "@ald/contracts";
import { Button } from "@ald/ui";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";

import {
  durationInputError,
  isDurationInputDraft,
  parseDurationMinutes,
} from "./attendance-duration";
import { currentBusinessMonth } from "./business-month";
import { ConfirmDialog } from "./confirm-dialog";
import { IntegerInput } from "./integer-input";
import { PayrollListTable } from "./payroll-list-table";
import { PayslipMobile } from "./payslip-mobile";
import { payslipDays, shiftMonth } from "./payslip-mobile-view";
import {
  isPayrollSent,
  isUnsentRevision,
  payslipSendWarnings,
  worksheetAmountError,
} from "./payroll-worksheet-view";
import { useUnsavedChangesGuard } from "./use-unsaved-changes-guard";

type BranchOption = Readonly<{ id: string; code: string; name: string }>;
type DayOverride = PayrollWorksheetValues["days"][number];
type DayField = Exclude<keyof DayOverride, "businessDate">;
type ComponentField = keyof PayrollWorksheetValues["components"];

const emptyWorksheet = (): PayrollWorksheetValues => ({ days: [], components: {} });

const statusLabels = {
  DRAFT: "Đang làm",
  CALCULATED: "Đã lưu",
  REVIEWED: "Đã lưu",
  LOCKED: "Đã gửi",
  PUBLISHED: "Đã gửi",
} as const;

const transitionLabels = {
  NONE: "Chưa xác định",
  RETAIN: "Giữ bậc",
  JUMP: "Tăng bậc",
  DOWN: "Giảm bậc",
} as const;

const previousCoinSourceLabels = {
  PUBLISHED_PAYROLL: "Phiếu lương đã gửi tháng trước",
  ATTENDANCE_LIVE: "Tự động từ Chấm công",
  MANUAL_BASELINE: "Nhập thủ công",
  NONE: "Chưa có dữ liệu",
} as const;

const exportKindLabels = {
  PAYSLIP_XLSX: "Phiếu lương Excel",
  PAYSLIP_PDF: "Phiếu lương PDF",
  BULK_ZIP: "Phiếu cả cơ sở (ZIP)",
} as const;

const exportStatusLabels = {
  QUEUED: "Đang chờ",
  PROCESSING: "Đang tạo",
  COMPLETED: "Đã xong",
  FAILED: "Bị lỗi",
} as const;

const unsavedQuestion = "Phiếu lương đang mở có thay đổi chưa lưu. Bỏ các thay đổi đó?";

const componentRows: readonly Readonly<{
  key: ComponentField;
  label: string;
  subtract?: boolean;
  signed?: boolean;
}>[] = [
  { key: "proratedSalary", label: "Lương theo công" },
  { key: "dailyRevenueBonus", label: "Thưởng xu theo ngày" },
  { key: "monthlyRevenueBonus", label: "Thưởng xu tháng (dữ liệu cũ)" },
  { key: "attendanceBonus", label: "Thưởng chuyên cần" },
  { key: "achievementBonus", label: "Thưởng thành tích" },
  { key: "retainLevelBonus", label: "Thưởng giữ bậc" },
  { key: "jumpLevelBonus", label: "Thưởng nhảy bậc" },
  { key: "overtimePay", label: "Tiền tăng ca" },
  { key: "otherBonus", label: "Thưởng khác", signed: true },
  { key: "penalties", label: "Tiền phạt", subtract: true },
  { key: "advance", label: "Tạm ứng", subtract: true },
] as const;

function StepButton({
  direction,
  disabled = false,
  label,
  onClick,
  title,
}: Readonly<{
  direction: "previous" | "next";
  disabled?: boolean;
  label: string;
  onClick: () => void;
  title?: string | undefined;
}>) {
  return (
    <button
      aria-label={label}
      className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-300 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
      disabled={disabled}
      onClick={onClick}
      title={title}
      type="button"
    >
      <svg aria-hidden className="size-4" fill="none" viewBox="0 0 16 16">
        <path
          d={direction === "previous" ? "M10 3 5 8l5 5" : "m6 3 5 5-5 5"}
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
    </button>
  );
}

/** Mũi tên lên/xuống đổi ngày; trái/phải đổi cột khi con trỏ đã ở mép chữ. */
function moveCellFocus(event: KeyboardEvent<HTMLTableElement>): void {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || event.altKey || event.ctrlKey || event.metaKey)
    return;
  const cell = input.closest("td");
  const row = cell?.closest("tr");
  if (!cell || !row) return;
  const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
  // Ô giờ tự dùng mũi tên trái/phải để chuyển giữa giờ và phút.
  if (horizontal && input.type === "time") return;
  const { selectionStart: start, selectionEnd: end, value } = input;
  const allSelected = start === 0 && end === value.length;
  let target: Element | null | undefined;
  if (event.key === "ArrowUp") target = row.previousElementSibling?.children[cell.cellIndex];
  if (event.key === "ArrowDown") target = row.nextElementSibling?.children[cell.cellIndex];
  if (event.key === "ArrowLeft" && (start === null || allSelected || end === 0)) {
    target = cell.previousElementSibling;
  }
  if (event.key === "ArrowRight" && (start === null || allSelected || start === value.length)) {
    target = cell.nextElementSibling;
  }
  const next = target?.querySelector("input");
  if (!next) return;
  event.preventDefault();
  next.focus();
}

function money(value: string | bigint | null): string {
  if (value === null) return "Chưa có";
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} ₫`;
}

function coins(value: string | bigint | null | undefined): string {
  if (value === null || value === undefined) return "Chưa có";
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} xu`;
}

function safeBigInt(value: string | undefined): bigint {
  return value && /^-?\d+$/.test(value) ? BigInt(value) : 0n;
}

function formatDuration(minutes: number): string {
  const safe = Number.isFinite(minutes) && minutes >= 0 ? Math.trunc(minutes) : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

function formatDate(value: string): string {
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

function formatOptionalDate(value: string | null): string {
  return value ? formatDate(value) : "Chưa cập nhật";
}

function machineCodeLabel(staff: PayrollPeriodDto["entries"][number]["staff"]): string {
  const codes = [
    ...new Set(
      staff.attendanceMachineCodeIntervals
        .map((interval) => interval.attendanceMachineCode)
        .filter((code): code is string => code !== null),
    ),
  ];
  if (codes.length === 0) return staff.attendanceMachineCode ?? "Chưa cập nhật";
  return codes.join(" → ");
}

function weekday(value: string): string {
  const date = new Date(`${value}T12:00:00+07:00`);
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

function own(object: object | undefined, key: PropertyKey): boolean {
  return object ? Object.prototype.hasOwnProperty.call(object, key) : false;
}

function PayrollDurationInput({
  ariaLabel,
  className,
  disabled,
  minutes,
  onCommit,
  overridden,
}: Readonly<{
  ariaLabel: string;
  className: string;
  overridden: boolean;
  disabled: boolean;
  minutes: number;
  onCommit: (minutes: number) => void;
}>) {
  const formatted = formatDuration(minutes);
  const [draft, setDraft] = useState(formatted);
  const error = durationInputError(draft);

  function commit() {
    const parsed = parseDurationMinutes(draft);
    if (parsed === null) {
      setDraft(formatted);
      return;
    }
    setDraft(formatDuration(parsed));
    if (parsed !== minutes) onCommit(parsed);
  }

  return (
    <input
      aria-invalid={error ? "true" : undefined}
      aria-label={ariaLabel}
      className={className}
      data-changed={overridden || undefined}
      disabled={disabled}
      inputMode="numeric"
      maxLength={5}
      onBlur={commit}
      onChange={(event) => {
        if (isDurationInputDraft(event.target.value)) setDraft(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          event.preventDefault();
          setDraft(formatted);
          event.currentTarget.blur();
        }
      }}
      pattern="\d{1,2}:[0-5]\d"
      placeholder="HH:mm"
      title={error ?? "Nhập thời lượng HH:mm, ví dụ 02:30"}
      type="text"
      value={draft}
    />
  );
}

const dayFieldLabels: Partial<Record<DayField, string>> = {
  checkInTime: "Giờ vào",
  checkOutTime: "Giờ ra",
  workUnits: "Công",
  revenueAmount: "Doanh số (xu)",
  rewardThresholdAmount: "Mốc xu",
  dailyRevenueBonus: "Thưởng",
  violationCategory: "Loại lỗi",
  violationDetail: "Chi tiết lỗi",
  penalties: "Tiền phạt",
  note: "Ghi chú",
};

function dayOverride(
  values: PayrollWorksheetValues,
  businessDate: string,
): DayOverride | undefined {
  return values.days.find((day) => day.businessDate === businessDate);
}

function displayedDayValue(
  row: PayrollDailyRowDto,
  values: PayrollWorksheetValues,
  field: DayField,
): unknown {
  const local = dayOverride(values, row.businessDate);
  if (own(local, field)) return local?.[field];
  if (row.overriddenFields.includes(field)) return row.source[field];
  return row[field];
}

function roundRational(
  numerator: bigint,
  denominator: bigint,
  mode: "HALF_UP" | "HALF_EVEN" | "FLOOR" | "CEILING",
): bigint {
  if (denominator <= 0n || numerator < 0n) return 0n;
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n || mode === "FLOOR") return quotient;
  if (mode === "CEILING") return quotient + 1n;
  const doubled = remainder * 2n;
  if (doubled > denominator) return quotient + 1n;
  if (doubled < denominator) return quotient;
  return mode === "HALF_UP" || quotient % 2n !== 0n ? quotient + 1n : quotient;
}

function roundMoney(
  numerator: bigint,
  denominator: bigint,
  unit: number,
  mode: "HALF_UP" | "HALF_EVEN" | "FLOOR" | "CEILING",
): bigint {
  const scale = BigInt(unit);
  return roundRational(numerator, denominator * scale, mode) * scale;
}

function decimalParts(values: readonly string[]): Readonly<{ numerator: bigint; scale: bigint }> {
  let scale = 1n;
  const parsed = values.map((value) => {
    const [, integer = "0", fraction = ""] = /^(\d+)(?:\.(\d+))?$/.exec(value) ?? [];
    const itemScale = 10n ** BigInt(fraction.length);
    if (itemScale > scale) scale = itemScale;
    return { numerator: BigInt(`${integer}${fraction}`), scale: itemScale };
  });
  return {
    numerator: parsed.reduce((total, item) => total + item.numerator * (scale / item.scale), 0n),
    scale,
  };
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const responseBody = await response.text();
  if (!contentType.includes("application/json")) {
    const error = new Error(
      response.status === 404
        ? "Không tìm thấy chức năng bảng lương trên máy chủ. Hãy tải lại trang."
        : `Máy chủ trả về phản hồi không hợp lệ (HTTP ${response.status}).`,
    );
    error.name = response.status === 409 ? "CONFLICT" : "API_ERROR";
    throw error;
  }
  let payload: {
    data?: T;
    error?: { message?: string };
  };
  try {
    payload = JSON.parse(responseBody) as typeof payload;
  } catch {
    const error = new Error(`Máy chủ trả về dữ liệu không đọc được (HTTP ${response.status}).`);
    error.name = "API_ERROR";
    throw error;
  }
  if (!response.ok || payload.data === undefined) {
    const error = new Error(payload.error?.message ?? "Không thể tải dữ liệu bảng lương.");
    error.name = response.status === 409 ? "CONFLICT" : "API_ERROR";
    throw error;
  }
  return payload.data;
}

function CellShell({
  children,
  overridden,
  onReset,
}: Readonly<{ children: ReactNode; overridden: boolean; onReset: () => void }>) {
  return (
    <div className="relative min-w-0">
      {children}
      {overridden ? (
        <button
          aria-label="Dùng lại giá trị tự tính"
          className="absolute -right-1.5 -top-2 z-10 grid size-5 place-items-center rounded-full border border-amber-400 bg-white text-xs leading-none text-amber-900 hover:bg-amber-100"
          onClick={onReset}
          title="Dùng lại giá trị tự tính"
          type="button"
        >
          ↺
        </button>
      ) : null}
    </div>
  );
}

function fieldClass(overridden: boolean, className: string): string {
  return `${className} ${overridden ? "!border-[#d9b93f] !bg-[#fff3c9]" : ""}`;
}

function amountClass(overridden: boolean, editable: boolean): string {
  const base = "w-40 !py-1.5 text-right font-semibold";
  return editable ? fieldClass(overridden, base) : `${base} !border-transparent !pr-0`;
}

function AmountRow({
  children,
  hint,
  label,
  onReset,
  readOnly = false,
  subtract = false,
}: Readonly<{
  children: ReactNode;
  hint?: string | undefined;
  label: string;
  onReset?: (() => void) | undefined;
  readOnly?: boolean;
  subtract?: boolean;
}>) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 border-b border-slate-200 py-1.5">
      <dt className="min-w-0">
        {label}
        {hint || onReset ? (
          <span className="block text-sm text-slate-500">
            {hint}
            {onReset ? (
              <button
                aria-label={`Dùng lại số tự tính của ${label}`}
                className="ml-2 font-medium text-brand-700 underline underline-offset-2"
                onClick={onReset}
                type="button"
              >
                Dùng lại
              </button>
            ) : null}
          </span>
        ) : null}
      </dt>
      <dd className="flex shrink-0 items-center gap-1.5">
        {subtract && !readOnly ? (
          <span aria-hidden className="text-rose-700">
            −
          </span>
        ) : null}
        <span className="block">{children}</span>
        <span className="text-slate-500">₫</span>
      </dd>
    </div>
  );
}

function InfoRow({
  children,
  hint,
  label,
}: Readonly<{ children: ReactNode; hint?: string; label: string }>) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 border-b border-slate-200 py-1.5">
      <dt className="min-w-0">
        {label}
        {hint ? <span className="block text-sm text-slate-500">{hint}</span> : null}
      </dt>
      <dd className="text-right font-semibold">{children}</dd>
    </div>
  );
}

export function PayrollWorkspace({
  branches,
  canManagePayroll,
}: Readonly<{
  branches: readonly BranchOption[];
  canManagePayroll: boolean;
}>) {
  const [month, setMonth] = useState(() => currentBusinessMonth());
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [period, setPeriod] = useState<PayrollPeriodDto | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState("ALL");
  const [employeeSearch, setEmployeeSearch] = useState("");
  const [worksheet, setWorksheet] = useState<PayrollWorksheetValues>(emptyWorksheet);
  const [standardDaysOff, setStandardDaysOff] = useState("");
  const [jobs, setJobs] = useState<readonly PayrollExportJobDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<"SEND" | "SYNC" | "SAVE" | null>(null);

  const selectedEntry = useMemo(
    () => period?.entries.find((entry) => entry.staff.id === selectedStaffId) ?? null,
    [period, selectedStaffId],
  );

  const filteredEntries = useMemo(() => {
    const query = employeeSearch.trim().toLocaleLowerCase("vi");
    if (!period || !query) return period?.entries ?? [];
    return period.entries.filter((entry) =>
      `${entry.staff.staffCode} ${machineCodeLabel(entry.staff)} ${entry.staff.fullName}`
        .toLocaleLowerCase("vi")
        .includes(query),
    );
  }, [employeeSearch, period]);

  const [sheetKey, setSheetKey] = useState(0);

  const loadWorkspace = useCallback(
    async (forceCalculate = false) => {
      if (!month || (canManagePayroll && !branchId)) {
        setPeriod(null);
        return;
      }
      setLoading(true);
      setError(null);
      setNotice(null);
      try {
        if (!canManagePayroll) {
          const result = await api<readonly PayrollPeriodDto[]>(
            `/api/payroll/periods?month=${encodeURIComponent(month)}`,
          );
          setPeriod(result[0] ?? null);
          setSelectedStaffId(result[0]?.entries[0]?.staff.id ?? "ALL");
          return;
        }
        let result = await api<PayrollPeriodDto>("/api/payroll/periods/ensure", {
          method: "POST",
          body: JSON.stringify({
            branchId,
            month,
          }),
        });
        if (forceCalculate && isPayrollSent(result)) {
          result = await api<PayrollPeriodDto>(`/api/payroll/periods/${result.id}/revisions`, {
            method: "POST",
            body: JSON.stringify({}),
          });
        }
        if (forceCalculate || result.entries.length === 0) {
          result = await api<PayrollPeriodDto>(`/api/payroll/periods/${result.id}/calculate`, {
            method: "POST",
            body: JSON.stringify({
              version: result.version,
            }),
          });
        }
        setPeriod(result);
        setSelectedStaffId((current) =>
          current === "ALL" || result.entries.some((entry) => entry.staff.id === current)
            ? current
            : "ALL",
        );
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : "Không thể mở kỳ lương.";
        setError(
          /salary rule|SALARY_RULES/i.test(message)
            ? "Chưa có Quy định lương áp dụng cho tháng này. Hãy vào menu Thưởng & phạt, mục Quy định lương để thiết lập."
            : message,
        );
        if (!canManagePayroll) {
          setPeriod(null);
          return;
        }
        try {
          const result = await api<readonly PayrollPeriodDto[]>(
            `/api/payroll/periods?branchId=${encodeURIComponent(branchId)}&month=${encodeURIComponent(month)}`,
          );
          setPeriod(result[0] ?? null);
        } catch {
          setPeriod(null);
        }
      } finally {
        setLoading(false);
      }
    },
    [branchId, canManagePayroll, month],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void loadWorkspace(), 0);
    return () => window.clearTimeout(timer);
  }, [loadWorkspace]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!selectedEntry) {
        setWorksheet(emptyWorksheet());
        return;
      }
      setWorksheet(selectedEntry.worksheetOverride?.values ?? emptyWorksheet());
      setStandardDaysOff(
        String(
          period?.standardDaysOff.overrideValue ??
            period?.standardDaysOff.appliedValue ??
            period?.standardDaysOff.ruleValue ??
            "",
        ),
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [period, selectedEntry]);

  const loadJobs = useCallback(async (periodId: string) => {
    try {
      setJobs(
        await api<readonly PayrollExportJobDto[]>(`/api/payroll/periods/${periodId}/exports`),
      );
    } catch {
      setJobs([]);
    }
  }, []);

  useEffect(() => {
    if (!period?.id) return;
    const timer = window.setTimeout(() => void loadJobs(period.id), 0);
    return () => window.clearTimeout(timer);
  }, [loadJobs, period?.id]);

  useEffect(() => {
    if (
      !period?.id ||
      !jobs.some((job) => job.status === "QUEUED" || job.status === "PROCESSING")
    ) {
      return;
    }
    const timer = window.setInterval(() => void loadJobs(period.id), 1_500);
    return () => window.clearInterval(timer);
  }, [jobs, loadJobs, period?.id]);

  function updateDay<K extends DayField>(
    businessDate: string,
    field: K,
    value: DayOverride[K] | undefined,
  ): void {
    setWorksheet((current) => {
      const existing = dayOverride(current, businessDate) ?? { businessDate };
      const mutable = { ...existing } as Record<string, unknown>;
      if (value === undefined) delete mutable[field];
      else mutable[field] = value;
      const next = mutable as DayOverride;
      const hasValues = Object.keys(next).some((key) => key !== "businessDate");
      return {
        ...current,
        days: [
          ...current.days.filter((day) => day.businessDate !== businessDate),
          ...(hasValues ? [next] : []),
        ].sort((left, right) => left.businessDate.localeCompare(right.businessDate)),
      };
    });
  }

  function updateComponent(field: ComponentField, value: string | undefined): void {
    setWorksheet((current) => {
      const components = { ...current.components };
      if (value === undefined) delete components[field];
      else components[field] = value;
      return { ...current, components };
    });
  }

  function updateTopLevel(
    field:
      | "baseSalaryAmount"
      | "previousMonthCoins"
      | "previousLevelCode"
      | "currentLevelCode"
      | "currentLevelName",
    value: string | null | undefined,
  ): void {
    setWorksheet((current) => {
      const next = { ...current } as Record<string, unknown>;
      if (value === undefined || (field === "baseSalaryAmount" && value === null)) {
        delete next[field];
      } else {
        next[field] = value;
      }
      return next as PayrollWorksheetValues;
    });
  }

  async function saveWorksheet(values = worksheet): Promise<void> {
    if (!period || !selectedEntry) return;
    const amountError = worksheetAmountError(values);
    if (amountError) {
      setError(amountError);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<PayrollPeriodDto>(`/api/payroll/periods/${period.id}/worksheet`, {
        method: "PUT",
        body: JSON.stringify({
          staffId: selectedEntry.staff.id,
          periodVersion: period.version,
          overrideVersion: selectedEntry.worksheetOverride?.version ?? null,
          standardDaysOffOverride: standardDaysOff.trim() === "" ? null : Number(standardDaysOff),
          values,
        }),
      });
      setPeriod(result);
      setSelectedStaffId(selectedEntry.staff.id);
      setNotice("Đã lưu và tính lại bảng lương.");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Không thể lưu bảng lương.";
      setError(
        caught instanceof Error && caught.name === "CONFLICT"
          ? `${message} Dữ liệu trên màn hình chưa bị mất; hãy tải lại trước khi lưu tiếp.`
          : message,
      );
    } finally {
      setBusy(false);
    }
  }

  async function syncAttendance(): Promise<void> {
    if (!period || !selectedEntry) {
      await loadWorkspace(true);
      return;
    }
    if (isPayrollSent(period)) {
      await saveWorksheet(worksheet);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<PayrollPeriodDto>(`/api/payroll/periods/${period.id}/calculate`, {
        method: "POST",
        body: JSON.stringify({
          version: period.version,
        }),
      });
      setPeriod(result);
      setNotice("Đã đồng bộ dữ liệu nguồn và giữ nguyên các ô đã chỉnh.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể đồng bộ dữ liệu nguồn.");
    } finally {
      setBusy(false);
    }
  }

  async function sendPayslips(): Promise<void> {
    if (!period) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<PayrollPeriodDto>(`/api/payroll/periods/${period.id}/send`, {
        method: "POST",
        body: JSON.stringify({ version: period.version }),
      });
      setPeriod(result);
      setNotice("Đã gửi phiếu lương mới nhất cho nhân viên.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể gửi phiếu lương.");
    } finally {
      setBusy(false);
    }
  }

  /** Sửa kỳ đã gửi sẽ tạo bản mới, nên luôn hỏi trước; kỳ chưa gửi thì làm ngay. */
  function requestChange(action: "SYNC" | "SAVE"): void {
    if (period && isPayrollSent(period)) setConfirmation(action);
    else void (action === "SYNC" ? syncAttendance() : saveWorksheet());
  }

  function confirmAction(): void {
    const action = confirmation;
    setConfirmation(null);
    if (action === "SEND") void sendPayslips();
    if (action === "SYNC") void syncAttendance();
    if (action === "SAVE") void saveWorksheet();
  }

  async function requestExport(
    kind: "PAYSLIP_XLSX" | "PAYSLIP_PDF" | "BULK_ZIP",
    staffId?: string,
  ): Promise<void> {
    if (!period) return;
    setBusy(true);
    setError(null);
    try {
      await api<PayrollExportJobDto>(`/api/payroll/periods/${period.id}/exports`, {
        method: "POST",
        body: JSON.stringify({ kind, staffId: staffId ?? null }),
      });
      await loadJobs(period.id);
      setNotice("Đã đưa file vào hàng đợi xuất dữ liệu.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể tạo file.");
    } finally {
      setBusy(false);
    }
  }

  function printPayroll(): void {
    if (!period || period.entries.length === 0) return;
    if (dirty) {
      setError("Bạn đang có thay đổi chưa lưu. Hãy lưu trước khi in bảng lương.");
      return;
    }
    const params = new URLSearchParams();
    if (selectedStaffId !== "ALL") params.set("staffId", selectedStaffId);
    const target = `/api/payroll/periods/${period.id}/print${
      params.size > 0 ? `?${params.toString()}` : ""
    }`;
    const opened = window.open(target, "_blank");
    if (!opened) {
      setError("Trình duyệt đã chặn cửa sổ in. Hãy cho phép pop-up rồi thử lại.");
    } else {
      opened.opener = null;
    }
  }

  async function download(jobId: string): Promise<void> {
    try {
      const result = await api<{ url: string }>(`/api/payroll/exports/${jobId}/download`);
      window.location.assign(result.url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể tải file.");
    }
  }

  const editableRows = selectedEntry?.dailyRows ?? [];
  const workUnits = decimalParts(
    editableRows.map((row) => String(displayedDayValue(row, worksheet, "workUnits") ?? "0")),
  );
  const liveMinutes = editableRows.reduce(
    (total, row) => total + Number(displayedDayValue(row, worksheet, "actualLiveMinutes") ?? 0),
    0,
  );
  const overtimeMinutes = editableRows.reduce(
    (total, row) => total + Number(displayedDayValue(row, worksheet, "overtimeMinutes") ?? 0),
    0,
  );
  const totalCoins = editableRows.reduce(
    (total, row) =>
      total + safeBigInt(String(displayedDayValue(row, worksheet, "revenueAmount") ?? "0")),
    0n,
  );
  const dailyBonusFromRows = editableRows.reduce(
    (total, row) =>
      total + safeBigInt(String(displayedDayValue(row, worksheet, "dailyRevenueBonus") ?? "0")),
    0n,
  );
  const penaltiesFromRows = editableRows.reduce(
    (total, row) =>
      total + safeBigInt(String(displayedDayValue(row, worksheet, "penalties") ?? "0")),
    0n,
  );

  function calculatedComponent(field: ComponentField): string {
    if (!selectedEntry || !period) return "0";
    if (field === "dailyRevenueBonus") return dailyBonusFromRows.toString();
    if (field === "penalties") return penaltiesFromRows.toString();
    if (field === "proratedSalary") return selectedEntry.calculatedComponents.proratedSalary;
    const policy = period.salaryPolicy;
    const payableDays =
      standardDaysOff.trim() === ""
        ? period.standardDaysOff.standardPayableDays
        : period.standardDaysOff.daysInMonth - Number(standardDaysOff);
    const baseSalary = safeBigInt(worksheet.baseSalaryAmount ?? selectedEntry.sourceBaseSalary);
    if (
      field === "overtimePay" &&
      payableDays &&
      payableDays > 0 &&
      policy.standardDailyMinutes &&
      policy.overtimeMultiplierBps !== null &&
      policy.roundingUnit &&
      policy.roundingMode &&
      policy.roundingApplyAt === "COMPONENT"
    ) {
      return roundMoney(
        baseSalary * BigInt(overtimeMinutes) * BigInt(policy.overtimeMultiplierBps),
        BigInt(payableDays) * BigInt(policy.standardDailyMinutes) * 10_000n,
        policy.roundingUnit,
        policy.roundingMode,
      ).toString();
    }
    return selectedEntry.calculatedComponents[field];
  }

  function effectiveComponent(field: ComponentField): string {
    return own(worksheet.components, field)
      ? (worksheet.components[field] ?? "0")
      : calculatedComponent(field);
  }

  function mobileDays() {
    return payslipDays(
      editableRows.map((row) => {
        const text = (field: DayField) => {
          const value = displayedDayValue(row, worksheet, field);
          return value === null || value === undefined || value === "" ? null : String(value);
        };
        return {
          businessDate: row.businessDate,
          title: `${weekday(row.businessDate)}, ${formatDate(row.businessDate)}`,
          checkInTime: text("checkInTime"),
          checkOutTime: text("checkOutTime"),
          actualLiveMinutes: Number(text("actualLiveMinutes") ?? 0),
          overtimeMinutes: Number(text("overtimeMinutes") ?? 0),
          workUnits: text("workUnits") ?? "0",
          revenueAmount: revenueVisible ? (text("revenueAmount") ?? "0") : undefined,
          dailyRevenueBonus: text("dailyRevenueBonus") ?? "0",
          violationCategory: text("violationCategory"),
          violationDetail: text("violationDetail"),
          penalties: text("penalties") ?? "0",
          note: text("note"),
        };
      }),
      { coins, duration: formatDuration, money },
    );
  }

  function allowLeaving(): boolean {
    if (busy) return false;
    return !(canManagePayroll && dirty) || window.confirm(unsavedQuestion);
  }

  function changeMonth(nextMonth: string) {
    if (nextMonth === month || !allowLeaving()) return;
    setMonth(nextMonth);
    setSelectedStaffId("ALL");
  }

  function changeBranch(nextBranchId: string) {
    if (nextBranchId === branchId || !allowLeaving()) return;
    setBranchId(nextBranchId);
    setSelectedStaffId("ALL");
  }

  function changeStaff(nextStaffId: string) {
    if (nextStaffId === selectedStaffId || !allowLeaving()) return;
    setNotice(null);
    setSelectedStaffId(nextStaffId);
  }

  function discardChanges() {
    if (!window.confirm(unsavedQuestion)) return;
    setWorksheet(originalWorksheet);
    setStandardDaysOff(originalStandardDaysOff);
    setError(null);
    // Dựng lại ô nhập để bỏ cả phần chữ đang gõ dở chưa hợp lệ.
    setSheetKey((current) => current + 1);
  }

  function lineNote(key: ComponentField): Readonly<{ note?: string }> {
    if (key === "proratedSalary" && selectedEntry) {
      return { note: `${Number(selectedEntry.workUnits).toLocaleString("vi-VN")} công` };
    }
    if (key === "dailyRevenueBonus") {
      const count = editableRows.filter(
        (row) => safeBigInt(String(displayedDayValue(row, worksheet, key) ?? "0")) > 0n,
      ).length;
      if (count > 0) return { note: `${count} ngày đạt mốc` };
    }
    return {};
  }

  const previewTotal = componentRows.reduce((total, row) => {
    const value = safeBigInt(effectiveComponent(row.key));
    return row.subtract ? total - value : total + value;
  }, 0n);

  const originalWorksheet = selectedEntry?.worksheetOverride?.values ?? emptyWorksheet();
  const originalStandardDaysOff = String(
    period?.standardDaysOff.overrideValue ??
      period?.standardDaysOff.appliedValue ??
      period?.standardDaysOff.ruleValue ??
      "",
  );
  const dirty =
    selectedEntry !== null &&
    (JSON.stringify(worksheet) !== JSON.stringify(originalWorksheet) ||
      standardDaysOff !== originalStandardDaysOff);
  useUnsavedChangesGuard(canManagePayroll && dirty, unsavedQuestion);

  const unsentRevision = canManagePayroll && period !== null && isUnsentRevision(period);
  const sendWarnings = payslipSendWarnings(period?.entries ?? []);
  // Server bỏ hẳn các trường doanh số khi công ty ẩn với nhân viên; không hiển thị thành "0 xu".
  const revenueVisible = selectedEntry?.currentMonthCoins !== undefined;
  const entries = period?.entries ?? [];
  const staffIndex = entries.findIndex((entry) => entry.staff.id === selectedStaffId);
  const payableDays =
    standardDaysOff === ""
      ? period?.standardDaysOff.standardPayableDays
      : (period?.standardDaysOff.daysInMonth ?? 0) - Number(standardDaysOff);

  const statusBadge = period ? (
    <span
      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[0.8125rem] font-semibold ${
        unsentRevision ? "bg-amber-100 text-amber-900" : "bg-brand-100 text-brand-800"
      }`}
    >
      {unsentRevision
        ? `Bản sửa lần ${period.revision - 1}, chưa gửi`
        : statusLabels[period.status]}
    </span>
  ) : null;

  return (
    <section className={canManagePayroll ? "-mt-1 min-w-0" : "min-w-0"}>
      {canManagePayroll ? (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <h1 className="w-full text-[1.75rem] font-bold leading-10 tracking-tight xl:w-auto">
            Bảng lương
          </h1>
          <label className="grid w-40 gap-1 text-[0.8125rem] text-slate-500">
            Tháng
            <input
              aria-label="Chọn tháng lương"
              className="h-11 text-[0.9375rem] font-medium text-slate-900"
              disabled={busy}
              onChange={(event) => changeMonth(event.target.value)}
              type="month"
              value={month}
            />
          </label>
          <label className="grid min-w-0 flex-1 basis-40 gap-1 text-[0.8125rem] text-slate-500 md:max-w-64">
            Cơ sở
            <select
              aria-label="Chọn cơ sở tính lương"
              className="h-11 text-[0.9375rem] font-medium text-slate-900"
              disabled={!month || busy}
              onChange={(event) => changeBranch(event.target.value)}
              value={branchId}
            >
              <option value="">Chọn cơ sở</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} — {branch.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex min-w-0 flex-[2] basis-72 items-end gap-1.5 md:max-w-md">
            <label className="grid min-w-0 flex-1 gap-1 text-[0.8125rem] text-slate-500">
              {staffIndex >= 0 ? `Nhân viên (${staffIndex + 1}/${entries.length})` : "Nhân viên"}
              <select
                aria-label="Chọn nhân viên trong bảng lương"
                className="h-11 w-full text-[0.9375rem] font-medium text-slate-900"
                disabled={!period || loading || busy}
                onChange={(event) => changeStaff(event.target.value)}
                value={selectedStaffId}
              >
                <option value="ALL">Tất cả nhân viên</option>
                {entries.map((entry) => (
                  <option key={entry.staff.id} value={entry.staff.id}>
                    {entry.staff.fullName}, {entry.staff.staffCode}
                  </option>
                ))}
              </select>
            </label>
            {(["previous", "next"] as const).map((direction) => {
              const target =
                staffIndex < 0 ? undefined : entries[staffIndex + (direction === "next" ? 1 : -1)];
              return (
                <StepButton
                  direction={direction}
                  disabled={!target || loading || busy}
                  key={direction}
                  label={direction === "next" ? "Nhân viên sau" : "Nhân viên trước"}
                  onClick={() => target && changeStaff(target.staff.id)}
                  title={target?.staff.fullName}
                />
              );
            })}
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">
              Tháng {month.slice(5, 7)}/{month.slice(0, 4)}
            </h2>
            {statusBadge}
          </div>
          <div className="mt-4 flex min-w-0 items-end gap-2 sm:max-w-sm">
            <StepButton
              direction="previous"
              label="Tháng trước"
              onClick={() => changeMonth(shiftMonth(month, -1))}
            />
            <label className="min-w-0 flex-1 text-xs font-medium text-slate-700">
              Chọn tháng
              <input
                className="mt-1 block h-11 w-full text-sm"
                onChange={(event) => changeMonth(event.target.value)}
                type="month"
                value={month}
              />
            </label>
            <StepButton
              direction="next"
              label="Tháng sau"
              onClick={() => changeMonth(shiftMonth(month, 1))}
            />
          </div>
        </>
      )}

      {unsentRevision ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Nhân viên vẫn đang xem phiếu đã gửi trước đó. Bấm “Gửi phiếu lương” để họ thấy bản sửa
          này.
        </p>
      ) : null}
      {confirmation && period ? (
        <ConfirmDialog
          confirmLabel={confirmation === "SEND" ? "Gửi phiếu lương" : "Tạo bản sửa"}
          onCancel={() => setConfirmation(null)}
          onConfirm={confirmAction}
          title={confirmation === "SEND" ? "Gửi phiếu lương?" : "Sửa kỳ lương đã gửi?"}
        >
          {confirmation === "SEND" ? (
            <>
              <p>
                Gửi phiếu kỳ {period.month.slice(5, 7)}/{period.month.slice(0, 4)} cho{" "}
                <strong>toàn bộ {period.entries.length} nhân viên</strong> của {period.branch.name}.
                Tổng thực nhận: <strong>{money(period.totals.totalIncome)}</strong>.
              </p>
              {sendWarnings.zeroSalary.length > 0 ? (
                <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
                  Lương cơ bản đang là 0 ₫: {sendWarnings.zeroSalary.join(", ")}.
                </p>
              ) : null}
              {sendWarnings.nonPositiveIncome.length > 0 ? (
                <p className="rounded-lg bg-rose-50 p-3 text-rose-800">
                  Thực nhận bằng 0 hoặc âm: {sendWarnings.nonPositiveIncome.join(", ")}.
                </p>
              ) : null}
            </>
          ) : (
            <p>
              Kỳ này đã gửi cho nhân viên. Hệ thống sẽ tạo một bản sửa mới và giữ nguyên bản đã gửi;
              nhân viên chỉ thấy bản sửa sau khi bạn bấm “Gửi phiếu lương” lần nữa.
            </p>
          )}
        </ConfirmDialog>
      ) : null}

      {error ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{error}</span>
          {/Quy định lương/.test(error) ? (
            <a className="font-semibold underline" href="/rules">
              Mở Quy định lương
            </a>
          ) : (
            <button
              className="font-semibold underline"
              onClick={() => void loadWorkspace()}
              type="button"
            >
              Tải lại
            </button>
          )}
        </div>
      ) : null}
      {notice ? (
        <div className="mt-4 break-words rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm text-brand-800 [overflow-wrap:anywhere]">
          {notice}
        </div>
      ) : null}
      {loading ? <p className="mt-6 text-sm text-slate-500">Đang chuẩn bị bảng lương…</p> : null}

      {!loading && period && canManagePayroll && !selectedEntry ? (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
              <div className="min-w-0 flex-1 sm:max-w-72">
                <input
                  aria-label="Tìm nhân viên trong bảng lương"
                  className="h-10 w-full text-sm max-md:h-11"
                  onChange={(event) => setEmployeeSearch(event.target.value)}
                  placeholder="Tìm theo tên, mã hồ sơ, mã máy"
                  type="search"
                  value={employeeSearch}
                />
              </div>
              {statusBadge}
            </div>
            {entries.length > 0 ? (
              <div className="flex flex-wrap gap-2.5">
                <Button
                  disabled={busy}
                  onClick={() => requestChange("SYNC")}
                  title="Lấy lại dữ liệu mới nhất từ Chấm công, giữ nguyên các ô đã sửa riêng"
                  type="button"
                  variant="secondary"
                >
                  Đồng bộ từ chấm công
                </Button>
                <Button disabled={busy} onClick={printPayroll} type="button" variant="secondary">
                  In bảng lương
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => void requestExport("BULK_ZIP")}
                  title="Tạo một file nén chứa phiếu lương của cả cơ sở"
                  type="button"
                  variant="secondary"
                >
                  Tải phiếu cả cơ sở
                </Button>
              </div>
            ) : null}
          </div>
          <div className="mt-2">
            <PayrollListTable
              entries={filteredEntries}
              machineCode={machineCodeLabel}
              onSelect={changeStaff}
              period={period}
            />
          </div>
          {entries.length > 0 ? (
            <div className="sticky bottom-0 z-30 -mx-4 flex flex-wrap items-center justify-end gap-3 border-y border-slate-200 bg-white px-4 py-2 sm:-mx-7 sm:px-7">
              <p className="min-w-0 flex-1 basis-60 text-[0.9375rem]">
                {entries.length} nhân viên, thực nhận{" "}
                <strong>{money(period.totals.totalIncome)}</strong>
                {sendWarnings.zeroSalary.length > 0 ? (
                  <span className="block text-sm text-amber-900">
                    {sendWarnings.zeroSalary.length} người chưa có lương cơ bản
                  </span>
                ) : null}
              </p>
              <Button
                className="min-h-11 whitespace-nowrap"
                disabled={busy || isPayrollSent(period)}
                onClick={() => setConfirmation("SEND")}
                type="button"
              >
                {isPayrollSent(period) ? "Đã gửi phiếu lương" : "Gửi phiếu lương"}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {!loading && selectedEntry && period ? (
        <div key={`${selectedEntry.staff.id}:${sheetKey}`}>
          <div
            className={`mt-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 ${
              canManagePayroll ? "" : "max-md:hidden"
            }`}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-500">
              {canManagePayroll ? (
                <>
                  <button
                    className="min-h-10 font-semibold text-brand-700 underline underline-offset-4"
                    onClick={() => changeStaff("ALL")}
                    type="button"
                  >
                    Về danh sách
                  </button>
                  {statusBadge}
                </>
              ) : (
                <strong className="text-base text-slate-900">{selectedEntry.staff.fullName}</strong>
              )}
              <span>
                Mã máy chấm công:{" "}
                <strong className="text-slate-900">{machineCodeLabel(selectedEntry.staff)}</strong>
              </span>
              {canManagePayroll ? (
                <label className="flex items-center gap-2">
                  Ngày nghỉ chuẩn
                  <input
                    className={fieldClass(
                      period.standardDaysOff.overrideValue !== null ||
                        standardDaysOff !== originalStandardDaysOff,
                      "h-9 w-16 text-right",
                    )}
                    disabled={busy}
                    max={30}
                    min={0}
                    onChange={(event) => setStandardDaysOff(event.target.value)}
                    title={`Theo quy định: ${period.standardDaysOff.ruleValue ?? "chưa có"}. Áp dụng cho cả cơ sở trong tháng.`}
                    type="number"
                    value={standardDaysOff}
                  />
                  <span>
                    còn <strong className="text-slate-900">{payableDays ?? "–"}</strong> công chuẩn
                  </span>
                </label>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2.5">
              {canManagePayroll ? (
                <Button
                  disabled={busy || dirty}
                  onClick={() => requestChange("SYNC")}
                  title={
                    dirty
                      ? "Hãy lưu hoặc bỏ thay đổi trước"
                      : "Lấy lại dữ liệu mới nhất từ Chấm công, giữ nguyên các ô đã sửa riêng"
                  }
                  type="button"
                  variant="secondary"
                >
                  Đồng bộ từ chấm công
                </Button>
              ) : null}
              <Button
                disabled={busy || dirty}
                onClick={printPayroll}
                title={dirty ? "Hãy lưu hoặc bỏ thay đổi trước" : undefined}
                type="button"
                variant="secondary"
              >
                In phiếu
              </Button>
              {(
                [
                  ["PAYSLIP_XLSX", "Tạo Excel"],
                  ["PAYSLIP_PDF", "Tạo PDF"],
                ] as const
              ).map(([kind, label]) => (
                <Button
                  disabled={busy || dirty}
                  key={kind}
                  onClick={() => void requestExport(kind, selectedEntry.staff.id)}
                  title={dirty ? "Hãy lưu hoặc bỏ thay đổi trước" : undefined}
                  type="button"
                  variant="secondary"
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>

          {!canManagePayroll ? (
            <PayslipMobile
              baseSalary={money(worksheet.baseSalaryAmount ?? selectedEntry.sourceBaseSalary)}
              days={mobileDays()}
              lines={componentRows
                .map((row) => ({ ...row, amount: effectiveComponent(row.key) }))
                .filter((row) => row.key === "proratedSalary" || safeBigInt(row.amount) !== 0n)
                .map((row) => ({
                  key: row.key,
                  label: row.label,
                  value: money(row.amount),
                  subtract: row.subtract ?? false,
                  ...lineNote(row.key),
                }))}
              onExportPdf={() => void requestExport("PAYSLIP_PDF", selectedEntry.staff.id)}
              onPrint={printPayroll}
              busy={busy}
              totalIncome={money(selectedEntry.totalIncome)}
            />
          ) : null}

          <div className="mt-5 grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section
              aria-labelledby="payroll-components"
              className={canManagePayroll ? "" : "max-md:hidden"}
            >
              <h2 className="text-lg font-semibold" id="payroll-components">
                Các khoản lương
              </h2>
              <dl className="mt-2 border-t-2 border-brand-700 text-[0.9375rem]">
                <AmountRow
                  hint={
                    own(worksheet, "baseSalaryAmount")
                      ? `Trong hồ sơ: ${money(selectedEntry.sourceBaseSalary)}`
                      : "Lấy từ hồ sơ nhân viên"
                  }
                  label="Lương cơ bản"
                  onReset={
                    canManagePayroll && own(worksheet, "baseSalaryAmount")
                      ? () => updateTopLevel("baseSalaryAmount", undefined)
                      : undefined
                  }
                >
                  <IntegerInput
                    aria-label="Lương cơ bản áp dụng"
                    className={amountClass(own(worksheet, "baseSalaryAmount"), canManagePayroll)}
                    disabled={!canManagePayroll}
                    onValueChange={(nextValue) => updateTopLevel("baseSalaryAmount", nextValue)}
                    value={worksheet.baseSalaryAmount ?? selectedEntry.sourceBaseSalary}
                  />
                </AmountRow>
                {componentRows.map((row) => {
                  const overridden = own(worksheet.components, row.key);
                  const note = lineNote(row.key).note;
                  return (
                    <AmountRow
                      hint={overridden ? `Tự tính: ${money(calculatedComponent(row.key))}` : note}
                      key={row.key}
                      label={row.label}
                      onReset={
                        canManagePayroll && overridden
                          ? () => updateComponent(row.key, undefined)
                          : undefined
                      }
                      readOnly={!canManagePayroll}
                      subtract={row.subtract ?? false}
                    >
                      <IntegerInput
                        aria-label={row.label}
                        className={`${amountClass(overridden, canManagePayroll)} ${
                          row.subtract ? "text-rose-700" : ""
                        }`}
                        disabled={!canManagePayroll}
                        onValueChange={(nextValue) => updateComponent(row.key, nextValue)}
                        signed={row.signed ?? false}
                        value={effectiveComponent(row.key)}
                      />
                    </AmountRow>
                  );
                })}
                <div className="flex items-baseline justify-between gap-3 bg-brand-50 px-2 py-3">
                  <dt className="font-semibold">{dirty ? "Thực nhận dự tính" : "Thực nhận"}</dt>
                  <dd className="text-2xl font-bold text-brand-700">
                    {money(dirty ? previewTotal : selectedEntry.totalIncome)}
                  </dd>
                </div>
              </dl>
              {canManagePayroll ? (
                <p className="mt-2 text-sm text-slate-500">
                  Ô vàng là số đã sửa riêng, không lấy theo Chấm công.
                </p>
              ) : null}
            </section>

            <div className="grid content-start gap-6">
              <section aria-labelledby="payroll-level">
                <h2 className="text-lg font-semibold" id="payroll-level">
                  Bậc doanh số
                </h2>
                <dl className="mt-2 border-t-2 border-brand-700 text-[0.9375rem]">
                  {revenueVisible ? (
                    <InfoRow
                      hint={
                        previousCoinSourceLabels[
                          selectedEntry.monthlyLevel.previousMonthCoinsSource
                        ]
                      }
                      label="Tổng xu tháng trước"
                    >
                      {selectedEntry.monthlyLevel.previousMonthCoinsSource === "NONE" ||
                      selectedEntry.monthlyLevel.previousMonthCoinsSource === "MANUAL_BASELINE" ? (
                        <CellShell
                          onReset={() => updateTopLevel("previousMonthCoins", undefined)}
                          overridden={own(worksheet, "previousMonthCoins")}
                        >
                          <div className="flex items-center gap-1">
                            <IntegerInput
                              aria-label="Tổng xu tháng trước nhập thủ công"
                              className={fieldClass(
                                own(worksheet, "previousMonthCoins"),
                                "h-full min-w-0 flex-1 text-right",
                              )}
                              disabled={!canManagePayroll}
                              onValueChange={(nextValue) =>
                                updateTopLevel(
                                  "previousMonthCoins",
                                  nextValue === "" ? null : nextValue,
                                )
                              }
                              placeholder="Nhập số xu"
                              value={
                                own(worksheet, "previousMonthCoins")
                                  ? (worksheet.previousMonthCoins ?? "")
                                  : (selectedEntry.monthlyLevel.previousMonthCoins ?? "")
                              }
                            />
                            <span className="text-xs text-slate-500">xu</span>
                          </div>
                        </CellShell>
                      ) : (
                        coins(selectedEntry.monthlyLevel.previousMonthCoins)
                      )}
                    </InfoRow>
                  ) : null}
                  <InfoRow label="Bậc tháng trước">
                    {selectedEntry.monthlyLevel.previousLevelName ??
                      selectedEntry.monthlyLevel.previousLevelCode ??
                      "Chưa có"}
                  </InfoRow>
                  {revenueVisible ? (
                    <InfoRow label="Tổng xu tháng này">
                      {coins(selectedEntry.monthlyLevel.currentMonthCoins)}
                    </InfoRow>
                  ) : null}
                  <InfoRow
                    hint={transitionLabels[selectedEntry.monthlyLevel.transition]}
                    label="Bậc tháng này"
                  >
                    {selectedEntry.monthlyLevel.currentLevelName ??
                      selectedEntry.monthlyLevel.currentLevelCode ??
                      "Chưa đạt bậc"}
                  </InfoRow>
                  <InfoRow
                    hint={
                      selectedEntry.monthlyLevel.attendanceEligible
                        ? "Đủ điều kiện chuyên cần"
                        : "Chưa đủ điều kiện chuyên cần"
                    }
                    label="Ngày làm việc"
                  >
                    {selectedEntry.monthlyLevel.workedDayCount}/
                    {selectedEntry.monthlyLevel.attendanceRequiredDays ?? "–"} ngày
                  </InfoRow>
                </dl>
              </section>

              <section aria-labelledby="payroll-employment">
                <h2 className="text-lg font-semibold" id="payroll-employment">
                  Thử việc và chính thức
                </h2>
                <dl className="mt-2 border-t-2 border-brand-700 text-[0.9375rem]">
                  <InfoRow label="Ngày gia nhập">
                    {formatOptionalDate(selectedEntry.employmentSalary.joinedDate)}
                  </InfoRow>
                  <InfoRow label="Ngày lên chính thức">
                    {formatOptionalDate(selectedEntry.employmentSalary.officialDate)}
                  </InfoRow>
                  <InfoRow
                    hint={`${selectedEntry.employmentSalary.probationWorkUnits} công`}
                    label={`Lương thử việc (${new Intl.NumberFormat("vi-VN", {
                      maximumFractionDigits: 2,
                    }).format(selectedEntry.employmentSalary.probationSalaryRateBps / 100)}%)`}
                  >
                    {money(selectedEntry.employmentSalary.probationSalaryAmount)}
                  </InfoRow>
                  <InfoRow
                    hint={`${selectedEntry.employmentSalary.officialWorkUnits} công`}
                    label="Lương chính thức (100%)"
                  >
                    {money(selectedEntry.employmentSalary.officialSalaryAmount)}
                  </InfoRow>
                  <InfoRow label="Cộng lương theo công">
                    {money(selectedEntry.employmentSalary.calculatedProratedSalary)}
                  </InfoRow>
                </dl>
                {selectedEntry.employmentSalary.excludedBeforeJoinWorkUnits !== "0" ? (
                  <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                    Có {selectedEntry.employmentSalary.excludedBeforeJoinWorkUnits} công trước ngày
                    gia nhập không được tính vào lương theo công.
                  </p>
                ) : null}
              </section>
            </div>
          </div>

          <section
            aria-labelledby="payroll-days"
            className={`mt-7 ${canManagePayroll ? "" : "max-md:hidden"}`}
          >
            <h2 className="text-lg font-semibold" id="payroll-days">
              Từng ngày
            </h2>
            <div className="isolate mt-1 max-h-[calc(100dvh-11rem)] overflow-auto">
              <table
                className={`attendance-table min-w-[1240px] text-[0.8125rem] [&_input::-webkit-calendar-picker-indicator]:hidden [&_input::-webkit-inner-spin-button]:appearance-none ${
                  canManagePayroll ? "" : "attendance-table-readonly"
                }`}
                onKeyDown={moveCellFocus}
              >
                <thead>
                  <tr>
                    <th className="left-0 !z-30 w-24 min-w-24 text-left">Ngày</th>
                    <th className="w-24 min-w-24 text-left">Giờ vào</th>
                    <th className="w-24 min-w-24 text-left">Giờ ra</th>
                    <th className="w-16 min-w-16 text-right">Live</th>
                    <th className="w-16 min-w-16 text-right">Tăng ca</th>
                    <th className="w-16 min-w-16 text-right">Công</th>
                    {revenueVisible ? (
                      <>
                        <th className="w-28 min-w-28 text-right">Doanh số (xu)</th>
                        <th className="w-28 min-w-28 text-right">Mốc xu</th>
                      </>
                    ) : null}
                    <th className="w-24 min-w-24 text-right">Thưởng</th>
                    <th className="min-w-32 text-left">Loại lỗi</th>
                    <th className="min-w-32 text-left">Chi tiết lỗi</th>
                    <th className="w-24 min-w-24 text-right">Tiền phạt</th>
                    <th className="min-w-32 text-left">Ghi chú</th>
                  </tr>
                </thead>
                <tbody>
                  {editableRows.map((row) => {
                    const local = dayOverride(worksheet, row.businessDate);
                    const value = (field: DayField) => displayedDayValue(row, worksheet, field);
                    const reset = (field: DayField) =>
                      updateDay(row.businessDate, field, undefined);
                    const isOverridden = (field: DayField) => own(local, field);
                    // "Thứ 2" rút thành "T2" cho vừa cột Ngày cố định.
                    const day = weekday(row.businessDate).replace("Thứ ", "T");
                    const background = day === "CN" ? "bg-slate-100" : "bg-white";
                    return (
                      <tr className={background} key={row.businessDate}>
                        <th
                          className={`sticky left-0 z-20 whitespace-nowrap text-left font-semibold ${background}`}
                          title={formatDate(row.businessDate)}
                        >
                          <span className="mr-1 inline-block w-7 font-normal text-slate-500">
                            {day}
                          </span>
                          {formatDate(row.businessDate).slice(0, 5)}
                        </th>
                        {(["checkInTime", "checkOutTime"] as const).map((field) => (
                          <td key={field}>
                            <CellShell
                              onReset={() => reset(field)}
                              overridden={isOverridden(field)}
                            >
                              <input
                                aria-label={`${dayFieldLabels[field]} ${row.businessDate}`}
                                data-changed={isOverridden(field) || undefined}
                                disabled={!canManagePayroll}
                                onChange={(event) =>
                                  updateDay(
                                    row.businessDate,
                                    field,
                                    event.target.value === "" ? null : event.target.value,
                                  )
                                }
                                type="time"
                                value={String(value(field) ?? "")}
                              />
                            </CellShell>
                          </td>
                        ))}
                        {(["actualLiveMinutes", "overtimeMinutes"] as const).map((field) => (
                          <td key={field}>
                            <CellShell
                              onReset={() => reset(field)}
                              overridden={isOverridden(field)}
                            >
                              <PayrollDurationInput
                                ariaLabel={`${field === "actualLiveMinutes" ? "Thời lượng Live" : "Thời lượng tăng ca"} ${row.businessDate}`}
                                className="text-right"
                                overridden={isOverridden(field)}
                                disabled={!canManagePayroll}
                                key={`${selectedEntry.staff.id}:${row.businessDate}:${field}:${String(value(field) ?? 0)}`}
                                minutes={Number(value(field) ?? 0)}
                                onCommit={(minutes) => updateDay(row.businessDate, field, minutes)}
                              />
                            </CellShell>
                          </td>
                        ))}
                        <td>
                          <CellShell
                            onReset={() => reset("workUnits")}
                            overridden={isOverridden("workUnits")}
                          >
                            <input
                              aria-label={`${dayFieldLabels.workUnits} ${row.businessDate}`}
                              className="text-right"
                              data-changed={isOverridden("workUnits") || undefined}
                              disabled={!canManagePayroll}
                              min={0}
                              onChange={(event) =>
                                updateDay(row.businessDate, "workUnits", event.target.value)
                              }
                              step="0.5"
                              type="number"
                              value={String(value("workUnits") ?? "0")}
                            />
                          </CellShell>
                        </td>
                        {(revenueVisible
                          ? ([
                              "revenueAmount",
                              "rewardThresholdAmount",
                              "dailyRevenueBonus",
                            ] as const)
                          : (["dailyRevenueBonus"] as const)
                        ).map((field) => (
                          <td key={field}>
                            <CellShell
                              onReset={() => reset(field)}
                              overridden={isOverridden(field)}
                            >
                              <IntegerInput
                                aria-label={`${dayFieldLabels[field]} ${row.businessDate}`}
                                className="text-right"
                                data-changed={isOverridden(field) || undefined}
                                disabled={!canManagePayroll}
                                onValueChange={(nextValue) =>
                                  updateDay(
                                    row.businessDate,
                                    field,
                                    field === "rewardThresholdAmount" && nextValue === ""
                                      ? null
                                      : nextValue,
                                  )
                                }
                                value={String(value(field) ?? "")}
                              />
                            </CellShell>
                          </td>
                        ))}
                        {(["violationCategory", "violationDetail"] as const).map((field) => (
                          <td key={field}>
                            <CellShell
                              onReset={() => reset(field)}
                              overridden={isOverridden(field)}
                            >
                              <input
                                aria-label={`${dayFieldLabels[field]} ${row.businessDate}`}
                                data-changed={isOverridden(field) || undefined}
                                disabled={!canManagePayroll}
                                onChange={(event) =>
                                  updateDay(
                                    row.businessDate,
                                    field,
                                    event.target.value === "" ? null : event.target.value,
                                  )
                                }
                                value={String(value(field) ?? "")}
                              />
                            </CellShell>
                          </td>
                        ))}
                        <td>
                          <CellShell
                            onReset={() => reset("penalties")}
                            overridden={isOverridden("penalties")}
                          >
                            <IntegerInput
                              aria-label={`${dayFieldLabels.penalties} ${row.businessDate}`}
                              className="text-right"
                              data-changed={isOverridden("penalties") || undefined}
                              disabled={!canManagePayroll}
                              onValueChange={(nextValue) =>
                                updateDay(row.businessDate, "penalties", nextValue)
                              }
                              value={String(value("penalties") ?? "0")}
                            />
                          </CellShell>
                        </td>
                        <td>
                          <CellShell
                            onReset={() => reset("note")}
                            overridden={isOverridden("note")}
                          >
                            <input
                              aria-label={`${dayFieldLabels.note} ${row.businessDate}`}
                              data-changed={isOverridden("note") || undefined}
                              disabled={!canManagePayroll}
                              onChange={(event) =>
                                updateDay(
                                  row.businessDate,
                                  "note",
                                  event.target.value === "" ? null : event.target.value,
                                )
                              }
                              value={String(value("note") ?? "")}
                            />
                          </CellShell>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th className="left-0 !z-30 whitespace-nowrap text-left" scope="row">
                      Cả tháng
                    </th>
                    <td colSpan={2} />
                    <td className="text-right">{formatDuration(liveMinutes)}</td>
                    <td className="text-right">{formatDuration(overtimeMinutes)}</td>
                    <td className="text-right">
                      {(Number(workUnits.numerator) / Number(workUnits.scale)).toLocaleString(
                        "vi-VN",
                      )}
                    </td>
                    {revenueVisible ? (
                      <>
                        <td className="text-right">
                          {new Intl.NumberFormat("vi-VN").format(totalCoins)}
                        </td>
                        <td />
                      </>
                    ) : null}
                    <td className="text-right text-brand-700">{money(dailyBonusFromRows)}</td>
                    <td colSpan={2} />
                    <td className="text-right text-rose-700">{money(penaltiesFromRows)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {canManagePayroll ? (
            <div
              className={`sticky bottom-0 z-30 -mx-4 mt-5 flex flex-wrap items-center justify-end gap-3 border-y px-4 py-2 sm:-mx-7 sm:px-7 ${
                dirty ? "border-amber-300 bg-[#fff3c9]" : "border-slate-200 bg-white"
              }`}
            >
              <p aria-live="polite" className="min-w-0 flex-1 basis-60 text-[0.9375rem]">
                {dirty ? (
                  <>
                    <strong>Có thay đổi chưa lưu.</strong> Thực nhận dự tính {money(previewTotal)}
                  </>
                ) : (
                  <>
                    {selectedEntry.staff.fullName} thực nhận{" "}
                    <strong>{money(selectedEntry.totalIncome)}</strong>
                  </>
                )}
              </p>
              {dirty ? (
                <>
                  <Button
                    className="min-h-11"
                    disabled={busy}
                    onClick={discardChanges}
                    type="button"
                    variant="secondary"
                  >
                    Bỏ thay đổi
                  </Button>
                  <Button
                    className="min-h-11 whitespace-nowrap"
                    disabled={busy}
                    onClick={() => requestChange("SAVE")}
                    type="button"
                  >
                    {busy ? "Đang lưu…" : "Lưu thay đổi"}
                  </Button>
                </>
              ) : (
                <Button
                  className="min-h-11 whitespace-nowrap"
                  disabled={busy || isPayrollSent(period)}
                  onClick={() => setConfirmation("SEND")}
                  title="Gửi cho toàn bộ nhân viên của cơ sở"
                  type="button"
                >
                  {isPayrollSent(period) ? "Đã gửi phiếu lương" : "Gửi phiếu cả cơ sở"}
                </Button>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {!loading && !period && !error ? (
        <div className="mt-6 rounded-xl bg-slate-50 p-5 text-sm text-slate-500">
          {canManagePayroll
            ? "Chọn tháng và cơ sở để mở bảng lương."
            : "Chưa có phiếu lương đã gửi trong kỳ này."}
        </div>
      ) : null}

      {jobs.length > 0 ? (
        <section className="mt-6">
          <h2 className="text-lg font-semibold">File đã tạo gần đây</h2>
          <ul className="mt-2 border-t border-slate-200 text-sm">
            {jobs.map((job) => (
              <li
                className="flex min-h-12 items-center justify-between gap-3 border-b border-slate-200 py-1.5"
                key={job.id}
              >
                <span className="min-w-0">
                  {exportKindLabels[job.kind]}
                  <span className="block text-slate-500">
                    {exportStatusLabels[job.status]}
                    {job.status === "PROCESSING" ? ` ${job.progress}%` : ""}
                    {job.status === "FAILED" && job.errorMessage ? `: ${job.errorMessage}` : ""}
                  </span>
                </span>
                {job.status === "COMPLETED" ? (
                  <Button onClick={() => void download(job.id)} type="button" variant="secondary">
                    Tải về
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}
