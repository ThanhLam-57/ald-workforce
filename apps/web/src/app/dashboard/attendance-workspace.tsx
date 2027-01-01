"use client";

import type {
  AttendanceBatchSaveResultDto,
  AttendanceFilterOptionsDto,
  AttendanceMonthDayDto,
  AttendanceMonthDto,
  AttendanceRecordDto,
  AutomaticViolationReconcileSummaryDto,
  ViolationDto,
} from "@ald/contracts";
import { Button } from "@ald/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import {
  durationInputError,
  formatDurationMinutes,
  isDurationInputDraft,
  isNextDayCheckout,
  parseDurationMinutes,
} from "./attendance-duration";
import { postAttendanceBatch } from "./attendance-batch-client";
import { AttendanceMachineImportDialog } from "./attendance-machine-import-dialog";
import { attendanceMachineImportBlockedReason } from "./attendance-machine-import-view";
import { AttendanceViolations } from "./attendance-violations";
import { IntegerInput } from "./integer-input";
import { isIntegerInputValue } from "./integer-input-value";

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error" | "conflict";
type BatchSaveState = "idle" | "saving" | "saved" | "error";

type EditableDay = Readonly<{
  businessDate: string;
  dayOfWeek: number;
  record: AttendanceRecordDto | null;
  checkInTime: string;
  checkOutTime: string;
  workUnits: string;
  overtimeDuration: string;
  note: string;
  actualLiveDuration: string;
  revenueAmount: string;
  saveState: SaveState;
  message: string | null;
  conflictRecord: AttendanceRecordDto | null;
  violations: readonly ViolationDto[];
  calculatedPenaltyTotal: string;
  penaltyAmount: string;
  penaltyOverridden: boolean;
}>;

type ApiPayload = Readonly<{
  data?: unknown;
  error?: Readonly<{
    code?: unknown;
    message?: unknown;
    details?: unknown;
  }>;
}>;

const weekdayShortLabels = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

/** Chỉ báo những trạng thái cần chú ý; ô đã sửa được tô vàng riêng. */
const saveLabels: Partial<Record<SaveState, string>> = {
  saving: "Đang lưu…",
  error: "Lỗi lưu",
  conflict: "Xung đột",
};

function currentMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get("year")}-${values.get("month")}`;
}

function displayDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function displayTime(value: string | null): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}

function displayMoney(value: string): string {
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value))} ₫`;
}

function penaltyDraftValue(value: string): bigint {
  return /^\d+$/.test(value.trim()) ? BigInt(value) : 0n;
}

function nextDate(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function timestampFor(businessDate: string, time: string, nextBusinessDay = false): string | null {
  if (!time) return null;
  const date = nextBusinessDay ? nextDate(businessDate) : businessDate;
  return `${date}T${time}:00+07:00`;
}

function editableDay(day: AttendanceMonthDayDto): EditableDay {
  const record = day.attendance;
  return {
    businessDate: day.businessDate,
    dayOfWeek: day.dayOfWeek,
    record,
    checkInTime: displayTime(record?.checkInAt ?? null),
    checkOutTime: displayTime(record?.checkOutAt ?? null),
    workUnits: record?.workUnits ?? "0",
    overtimeDuration: formatDurationMinutes(record?.overtimeMinutes ?? 0),
    note: record?.note ?? "",
    actualLiveDuration: formatDurationMinutes(record?.actualLiveMinutes ?? 0),
    revenueAmount: record?.revenueAmount ?? "0",
    saveState: record ? "saved" : "idle",
    message: null,
    conflictRecord: null,
    violations: day.violations,
    calculatedPenaltyTotal: day.calculatedPenaltyTotal,
    penaltyAmount: record?.penaltyOverrideAmount ?? day.calculatedPenaltyTotal,
    penaltyOverridden:
      record?.penaltyOverrideAmount !== null && record?.penaltyOverrideAmount !== undefined,
  };
}

/** So ô đang nhập với dữ liệu đã lưu để tô vàng đúng ô vừa sửa. */
function changedFields(day: EditableDay): ReadonlySet<keyof EditableDay> {
  if (!["dirty", "error", "saving", "conflict"].includes(day.saveState)) return new Set();
  const saved = {
    checkInTime: displayTime(day.record?.checkInAt ?? null),
    checkOutTime: displayTime(day.record?.checkOutAt ?? null),
    workUnits: day.record?.workUnits ?? "0",
    overtimeDuration: formatDurationMinutes(day.record?.overtimeMinutes ?? 0),
    actualLiveDuration: formatDurationMinutes(day.record?.actualLiveMinutes ?? 0),
    revenueAmount: day.record?.revenueAmount ?? "0",
    note: day.record?.note ?? "",
    penaltyAmount: day.record?.penaltyOverrideAmount ?? day.calculatedPenaltyTotal,
  } as const;
  return new Set(
    (Object.keys(saved) as (keyof typeof saved)[]).filter((field) => saved[field] !== day[field]),
  );
}

function formatNumber(value: bigint | number): string {
  return new Intl.NumberFormat("vi-VN").format(value);
}

function errorMessage(payload: ApiPayload, fallback: string): string {
  return typeof payload.error?.message === "string" ? payload.error.message : fallback;
}

function batchConflictRecords(
  payload: ApiPayload,
): ReadonlyMap<string, AttendanceRecordDto | null> {
  const details = payload.error?.details;
  if (
    typeof details !== "object" ||
    details === null ||
    !("conflicts" in details) ||
    !Array.isArray(details.conflicts)
  ) {
    return new Map();
  }
  const result = new Map<string, AttendanceRecordDto | null>();
  for (const conflict of details.conflicts) {
    if (
      typeof conflict !== "object" ||
      conflict === null ||
      !("businessDate" in conflict) ||
      typeof conflict.businessDate !== "string"
    ) {
      continue;
    }
    const current =
      "current" in conflict &&
      typeof conflict.current === "object" &&
      conflict.current !== null &&
      "id" in conflict.current &&
      "version" in conflict.current
        ? (conflict.current as AttendanceRecordDto)
        : null;
    result.set(conflict.businessDate, current);
  }
  return result;
}

function rowFromRecord(day: EditableDay, record: AttendanceRecordDto): EditableDay {
  return editableDay({
    businessDate: day.businessDate,
    dayOfWeek: day.dayOfWeek,
    attendance: record,
    violations: day.violations,
    calculatedPenaltyTotal: day.calculatedPenaltyTotal,
    activePenaltyTotal: record.penaltyOverrideAmount ?? day.calculatedPenaltyTotal,
  });
}

function moveGridFocus(event: KeyboardEvent<HTMLElement>, rowIndex: number, columnIndex: number) {
  const movements: Partial<Record<string, readonly [number, number]>> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1],
  };
  const movement = movements[event.key];
  if (!movement) return;

  const [rowDelta, columnDelta] = movement;
  const next = document.querySelector<HTMLElement>(
    `[data-grid-row="${rowIndex + rowDelta}"][data-grid-col="${columnIndex + columnDelta}"]`,
  );
  if (next) {
    event.preventDefault();
    next.focus();
  }
}

export function AttendanceWorkspace({
  initialOptions,
  canOverridePenalty,
}: Readonly<{
  initialOptions: AttendanceFilterOptionsDto;
  canOverridePenalty: boolean;
}>) {
  const [branches, setBranches] = useState(initialOptions.branches);
  const [staff, setStaff] = useState(initialOptions.staff);
  const [branchId, setBranchId] = useState(initialOptions.selectedBranchId ?? "");
  const [staffId, setStaffId] = useState(initialOptions.staff[0]?.id ?? "");
  const [month, setMonth] = useState(initialOptions.month || currentMonth);
  const [dataset, setDataset] = useState<AttendanceMonthDto | null>(null);
  const [days, setDays] = useState<readonly EditableDay[]>([]);
  const [loading, setLoading] = useState(initialOptions.staff.length > 0);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [view, setView] = useState<"daily" | "monthly">("daily");
  const [refreshToken, setRefreshToken] = useState(0);
  const [batchSaveState, setBatchSaveState] = useState<BatchSaveState>("idle");
  const [batchMessage, setBatchMessage] = useState<string | null>(null);
  const [reconcilePreview, setReconcilePreview] =
    useState<AutomaticViolationReconcileSummaryDto | null>(null);
  const [reconcilePending, setReconcilePending] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);
  const [automaticWarnings, setAutomaticWarnings] = useState<
    AutomaticViolationReconcileSummaryDto["warnings"]
  >([]);
  const [machineImportOpen, setMachineImportOpen] = useState(false);
  const revenueLabel = "Doanh số (xu)";
  const daysRef = useRef(days);
  const batchSaving = useRef(false);
  const optionsController = useRef<AbortController | null>(null);
  const pendingCount = useMemo(
    () => days.filter((day) => day.saveState === "dirty" || day.saveState === "error").length,
    [days],
  );
  const conflictCount = useMemo(
    () => days.filter((day) => day.saveState === "conflict").length,
    [days],
  );
  const isAnySaving = useMemo(
    () => batchSaveState === "saving" || days.some((day) => day.saveState === "saving"),
    [batchSaveState, days],
  );
  const dailyRewardTotal = useMemo(
    () => days.reduce((total, day) => total + BigInt(day.record?.dailyReward.amount ?? "0"), 0n),
    [days],
  );
  const penaltyTotal = useMemo(
    () => days.reduce((total, day) => total + penaltyDraftValue(day.penaltyAmount), 0n),
    [days],
  );
  const monthTotals = useMemo(
    () => ({
      liveMinutes: days.reduce(
        (total, day) => total + (parseDurationMinutes(day.actualLiveDuration) ?? 0),
        0,
      ),
      overtimeMinutes: days.reduce(
        (total, day) => total + (parseDurationMinutes(day.overtimeDuration) ?? 0),
        0,
      ),
      // Công là bội số 0,25 nên cộng số thực không lệch.
      workUnits: days.reduce((total, day) => total + (Number(day.workUnits) || 0), 0),
      revenue: days.reduce((total, day) => total + penaltyDraftValue(day.revenueAmount), 0n),
    }),
    [days],
  );
  const pendingDates = useMemo(
    () =>
      days
        .filter((day) => day.saveState === "dirty" || day.saveState === "error")
        .map((day) => displayDate(day.businessDate).slice(0, 5)),
    [days],
  );
  const staffIndex = staff.findIndex((person) => person.id === staffId);
  const selectedBranch = useMemo(
    () => branches.find((branch) => branch.id === branchId) ?? null,
    [branchId, branches],
  );
  const selectedStaff = useMemo(
    () => staff.find((person) => person.id === staffId) ?? null,
    [staff, staffId],
  );
  const attendanceMachineCode = dataset?.staff.attendanceMachineCode ?? null;
  const machineImportBlockedReason = attendanceMachineImportBlockedReason({
    branchId,
    staffId,
    month,
    attendanceMachineCode,
    datasetReady: Boolean(dataset),
    optionsLoading,
    attendanceLoading: loading,
    pendingCount,
    conflictCount,
    saving: isAnySaving,
    reconciling: reconcilePending,
    hasReconcilePreview: reconcilePreview !== null,
  });
  const violationInteractionBlockedReason =
    pendingCount > 0 || conflictCount > 0 || isAnySaving
      ? "Hãy lưu hoặc xử lý toàn bộ thay đổi chấm công trước khi ghi lỗi."
      : null;
  const shouldGuardUnsavedChanges = pendingCount > 0 || conflictCount > 0 || isAnySaving;

  useEffect(() => {
    daysRef.current = days;
  }, [days]);

  useEffect(() => {
    if (!shouldGuardUnsavedChanges) return;

    const warnAboutUnsavedChanges = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const blockInternalNavigation = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      ) {
        return;
      }

      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const destination = new URL(link.href, window.location.href);
      if (
        destination.origin !== window.location.origin ||
        destination.href === window.location.href
      ) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      window.alert(
        isAnySaving
          ? "Dữ liệu đang được lưu. Vui lòng chờ hoàn tất trước khi rời màn hình."
          : "Còn dữ liệu chấm công chưa lưu. Hãy bấm “Lưu thay đổi” trước khi rời màn hình.",
      );
    };
    window.addEventListener("beforeunload", warnAboutUnsavedChanges);
    document.addEventListener("click", blockInternalNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", warnAboutUnsavedChanges);
      document.removeEventListener("click", blockInternalNavigation, true);
    };
  }, [isAnySaving, shouldGuardUnsavedChanges]);

  const replaceDay = useCallback(
    (businessDate: string, update: (day: EditableDay) => EditableDay) => {
      setDays((current) => {
        const next = current.map((day) => (day.businessDate === businessDate ? update(day) : day));
        daysRef.current = next;
        return next;
      });
    },
    [],
  );

  const saveAll = useCallback(async (): Promise<boolean> => {
    if (batchSaving.current) {
      setBatchSaveState("error");
      setBatchMessage("Dữ liệu đang được lưu. Vui lòng chờ hoàn tất.");
      return false;
    }
    const targets = daysRef.current.filter(
      (day) => day.saveState === "dirty" || day.saveState === "error",
    );
    if (targets.length === 0) {
      setBatchSaveState("saved");
      setBatchMessage("Không có thay đổi cần lưu.");
      return true;
    }

    const invalidDates = new Map<string, string>();
    const rows = targets.flatMap((day) => {
      const actualLiveMinutes = parseDurationMinutes(day.actualLiveDuration);
      const overtimeMinutes = parseDurationMinutes(day.overtimeDuration);
      if (actualLiveMinutes === null || overtimeMinutes === null) {
        invalidDates.set(
          day.businessDate,
          actualLiveMinutes === null
            ? "Live thực tế phải có dạng HH:mm, tối đa 48:00."
            : "Tăng ca phải có dạng HH:mm, tối đa 48:00.",
        );
        return [];
      }
      if (canOverridePenalty && day.penaltyOverridden && !/^\d+$/.test(day.penaltyAmount.trim())) {
        invalidDates.set(day.businessDate, "Tiền phạt phải là số nguyên không âm.");
        return [];
      }
      if (!isIntegerInputValue(day.revenueAmount || "0")) {
        invalidDates.set(day.businessDate, "Doanh số phải là số nguyên không âm, ví dụ 1.500.000.");
        return [];
      }
      const spansNextDay = isNextDayCheckout(day.checkInTime, day.checkOutTime);
      const hasWorkedValues =
        day.checkInTime !== "" ||
        day.checkOutTime !== "" ||
        Number(day.workUnits || "0") > 0 ||
        actualLiveMinutes > 0 ||
        overtimeMinutes > 0 ||
        Number(day.revenueAmount || "0") > 0;
      return [
        {
          businessDate: day.businessDate,
          attendanceId: day.record?.id ?? null,
          version: day.record?.version ?? null,
          checkInAt: timestampFor(day.businessDate, day.checkInTime),
          checkOutAt: timestampFor(day.businessDate, day.checkOutTime, spansNextDay),
          spansNextDay,
          workUnits: day.workUnits || "0",
          overtimeMinutes,
          note: day.note || null,
          status: hasWorkedValues ? ("PRESENT" as const) : ("DRAFT" as const),
          actualLiveMinutes,
          revenueAmount: day.revenueAmount || "0",
          ...(canOverridePenalty
            ? {
                penaltyOverrideAmount: day.penaltyOverridden ? day.penaltyAmount.trim() : null,
              }
            : {}),
        },
      ];
    });
    if (invalidDates.size > 0) {
      setDays((current) => {
        const next = current.map((day) =>
          invalidDates.has(day.businessDate)
            ? {
                ...day,
                saveState: "error" as const,
                message: invalidDates.get(day.businessDate)!,
              }
            : day,
        );
        daysRef.current = next;
        return next;
      });
      setBatchSaveState("error");
      setBatchMessage(`Có ${invalidDates.size} ngày nhập chưa đúng, xem lỗi ở từng dòng.`);
      return false;
    }

    batchSaving.current = true;
    setBatchSaveState("saving");
    setBatchMessage(`Đang lưu ${targets.length} ngày…`);
    setDays((current) => {
      const targetDates = new Set(targets.map((day) => day.businessDate));
      const next = current.map((day) =>
        targetDates.has(day.businessDate)
          ? { ...day, saveState: "saving" as const, message: null }
          : day,
      );
      daysRef.current = next;
      return next;
    });
    try {
      const response = await postAttendanceBatch({ staffId, month, rows });
      const payload = (await response.json()) as ApiPayload;
      if (!response.ok) {
        const message = errorMessage(payload, "Không thể lưu bảng chấm công.");
        const conflicts = response.status === 409 ? batchConflictRecords(payload) : new Map();
        const targetDates = new Set(targets.map((day) => day.businessDate));
        setDays((current) => {
          const next = current.map((day) => {
            if (!targetDates.has(day.businessDate)) return day;
            if (response.status === 409 && conflicts.has(day.businessDate)) {
              return {
                ...day,
                saveState: "conflict" as const,
                message,
                conflictRecord: conflicts.get(day.businessDate) ?? null,
              };
            }
            return {
              ...day,
              saveState: response.status === 409 ? ("dirty" as const) : ("error" as const),
              message: response.status === 409 ? "Chưa lưu vì có ngày khác bị xung đột." : message,
            };
          });
          daysRef.current = next;
          return next;
        });
        setBatchSaveState("error");
        setBatchMessage(
          response.status === 409
            ? `Có ${Math.max(conflicts.size, 1)} ngày bị người khác sửa. Chưa có thay đổi nào được lưu.`
            : message,
        );
        return false;
      }

      const result = payload.data as AttendanceBatchSaveResultDto;
      const nextDays = result.dataset.days.map(editableDay);
      setDataset(result.dataset);
      setDays(nextDays);
      daysRef.current = nextDays;
      setAutomaticWarnings(result.automaticViolationSummary.warnings);
      setBatchSaveState("saved");
      setBatchMessage(`Đã lưu ${result.savedCount} ngày.`);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Không thể lưu bảng chấm công.";
      const targetDates = new Set(targets.map((day) => day.businessDate));
      setDays((current) => {
        const next = current.map((day) =>
          targetDates.has(day.businessDate)
            ? { ...day, saveState: "error" as const, message }
            : day,
        );
        daysRef.current = next;
        return next;
      });
      setBatchSaveState("error");
      setBatchMessage(message);
      return false;
    } finally {
      batchSaving.current = false;
    }
  }, [canOverridePenalty, month, staffId]);

  const loadOptions = useCallback(
    async (nextMonth: string, requestedBranchId?: string): Promise<boolean> => {
      optionsController.current?.abort();
      const controller = new AbortController();
      optionsController.current = controller;
      setOptionsLoading(true);
      setOptionsError(null);
      const parameters = new URLSearchParams({ month: nextMonth });
      if (requestedBranchId) parameters.set("branchId", requestedBranchId);
      try {
        const response = await fetch(`/api/attendance/options?${parameters.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as ApiPayload;
        if (!response.ok) {
          throw new Error(errorMessage(payload, "Không thể tải bộ lọc chấm công."));
        }
        const next = payload.data as AttendanceFilterOptionsDto;
        setBranches(next.branches);
        setStaff(next.staff);
        setBranchId(next.selectedBranchId ?? "");
        setStaffId((current) =>
          next.staff.some((person) => person.id === current) ? current : (next.staff[0]?.id ?? ""),
        );
        setMonth(next.month);
        setDataset(null);
        setDays([]);
        daysRef.current = [];
        setLoadError(null);
        setPermissionDenied(false);
        setBatchSaveState("idle");
        setBatchMessage(null);
        setReconcilePreview(null);
        setReconcileError(null);
        setAutomaticWarnings([]);
        setLoading(next.staff.length > 0);
        setRefreshToken((current) => current + 1);
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return false;
        setOptionsError(error instanceof Error ? error.message : "Không thể tải bộ lọc chấm công.");
        return false;
      } finally {
        if (!controller.signal.aborted) setOptionsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!staffId) return;

    const controller = new AbortController();
    const parameters = new URLSearchParams({ staffId, month });
    if (branchId) parameters.set("branchId", branchId);
    void fetch(`/api/attendance?${parameters.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json()) as ApiPayload;
        if (!response.ok) {
          if (response.status === 403) setPermissionDenied(true);
          throw new Error(errorMessage(payload, "Không thể tải bảng chấm công."));
        }
        const nextDataset = payload.data as AttendanceMonthDto;
        const nextDays = nextDataset.days.map(editableDay);
        setDataset(nextDataset);
        setDays(nextDays);
        daysRef.current = nextDays;
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setDataset(null);
        setDays([]);
        setLoadError(error instanceof Error ? error.message : "Không thể tải bảng chấm công.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [branchId, month, refreshToken, staffId]);

  useEffect(
    () => () => {
      optionsController.current?.abort();
    },
    [],
  );

  function updateField<K extends keyof EditableDay>(
    businessDate: string,
    field: K,
    value: EditableDay[K],
  ) {
    replaceDay(businessDate, (day) => ({
      ...day,
      [field]: value,
      saveState: "dirty",
      message: null,
      conflictRecord: null,
    }));
    setBatchSaveState("idle");
    setBatchMessage(null);
  }

  function updatePenaltyAmount(businessDate: string, value: string) {
    replaceDay(businessDate, (day) => ({
      ...day,
      penaltyAmount: value,
      penaltyOverridden: true,
      saveState: "dirty",
      message: null,
      conflictRecord: null,
    }));
    setBatchSaveState("idle");
    setBatchMessage(null);
  }

  function resetPenaltyToCalculated(businessDate: string) {
    replaceDay(businessDate, (day) => ({
      ...day,
      penaltyAmount: day.calculatedPenaltyTotal,
      penaltyOverridden: false,
      saveState: "dirty",
      message: null,
      conflictRecord: null,
    }));
    setBatchSaveState("idle");
    setBatchMessage(null);
  }

  function updateDurationField(
    businessDate: string,
    field: "actualLiveDuration" | "overtimeDuration",
    value: string,
  ) {
    if (!isDurationInputDraft(value)) return;

    const error = durationInputError(value);
    replaceDay(businessDate, (day) => ({
      ...day,
      [field]: value,
      saveState: "dirty",
      message: error,
      conflictRecord: null,
    }));
    setBatchSaveState("idle");
    setBatchMessage(null);
  }

  function normalizeDurationField(
    businessDate: string,
    field: "actualLiveDuration" | "overtimeDuration",
  ) {
    const day = daysRef.current.find((candidate) => candidate.businessDate === businessDate);
    if (!day) return;
    const minutes = parseDurationMinutes(day[field]);
    if (minutes === null) return;
    replaceDay(businessDate, (current) => ({
      ...current,
      [field]: formatDurationMinutes(minutes),
      message: null,
    }));
  }

  function allowContextChange(): boolean {
    if (batchSaving.current) {
      window.alert("Dữ liệu đang được lưu. Vui lòng chờ hoàn tất rồi chuyển bộ lọc.");
      return false;
    }
    const unsettled = daysRef.current.filter((day) =>
      ["dirty", "error", "conflict"].includes(day.saveState),
    );
    if (unsettled.length === 0) return true;
    if (unsettled.some((day) => day.saveState === "conflict")) {
      window.alert("Hãy xử lý các ngày xung đột trước khi chuyển cơ sở, nhân viên hoặc tháng.");
      return false;
    }
    window.alert(
      `Còn ${unsettled.length} ngày chưa lưu. Hãy bấm “Lưu thay đổi” trước khi chuyển cơ sở, nhân viên hoặc tháng.`,
    );
    return false;
  }

  function discardChanges() {
    const count = daysRef.current.filter((day) =>
      ["dirty", "error", "conflict"].includes(day.saveState),
    ).length;
    if (count === 0 || batchSaving.current) return;
    if (!window.confirm(`Bỏ thay đổi chưa lưu của ${count} ngày? Dữ liệu đã lưu giữ nguyên.`)) {
      return;
    }
    setBatchSaveState("idle");
    setBatchMessage(null);
    // Tải lại từ máy chủ để dòng xung đột cũng về đúng phiên bản mới nhất.
    setDays([]);
    daysRef.current = [];
    refreshAttendance();
  }

  async function changeBranch(nextBranchId: string) {
    if (nextBranchId === branchId || !allowContextChange()) return;
    await loadOptions(month, nextBranchId);
  }

  async function changeMonth(nextMonth: string) {
    if (nextMonth === month || !allowContextChange()) return;
    await loadOptions(nextMonth, branchId || undefined);
  }

  async function changeStaff(nextStaffId: string) {
    if (nextStaffId === staffId || !allowContextChange()) return;
    setLoading(true);
    setLoadError(null);
    setPermissionDenied(false);
    setDataset(null);
    setDays([]);
    daysRef.current = [];
    setBatchSaveState("idle");
    setBatchMessage(null);
    setReconcilePreview(null);
    setReconcileError(null);
    setAutomaticWarnings([]);
    setStaffId(nextStaffId);
  }

  function refreshAttendance() {
    setLoading(true);
    setRefreshToken((current) => current + 1);
  }

  function openMachineImport() {
    if (machineImportBlockedReason) {
      setBatchSaveState("error");
      setBatchMessage(machineImportBlockedReason);
      return;
    }
    setBatchMessage(null);
    setMachineImportOpen(true);
  }

  function handleMachineImportComplete() {
    setBatchSaveState("saved");
    setBatchMessage("Đã nhập giờ vào, giờ ra và cập nhật bảng chấm công.");
    refreshAttendance();
  }

  function printAttendance() {
    if (pendingCount > 0 || conflictCount > 0) {
      setBatchSaveState("error");
      setBatchMessage("Hãy lưu toàn bộ thay đổi trước khi in.");
      return;
    }
    if (!dataset || !staffId || isAnySaving) return;
    const parameters = new URLSearchParams({ staffId, month });
    const opened = window.open(`/api/attendance/print?${parameters.toString()}`, "_blank");
    if (!opened) {
      setBatchSaveState("error");
      setBatchMessage("Trình duyệt đã chặn tab in. Hãy cho phép pop-up rồi thử lại.");
      return;
    }
    opened.opener = null;
  }

  async function reconcileAutomaticViolations(dryRun: boolean) {
    if (!staffId) return;
    setReconcilePending(true);
    setReconcileError(null);
    try {
      const response = await fetch("/api/attendance/automatic-violations/reconcile", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          staffId,
          month,
          dryRun,
        }),
      });
      const payload = (await response.json()) as ApiPayload;
      if (!response.ok) {
        throw new Error(errorMessage(payload, "Không thể tính lại lỗi tự động."));
      }
      const summary = payload.data as AutomaticViolationReconcileSummaryDto;
      setAutomaticWarnings(summary.warnings);
      if (dryRun) {
        setReconcilePreview(summary);
      } else {
        setReconcilePreview(null);
        setBatchSaveState("saved");
        setBatchMessage(
          `Đã tính lại lỗi tự động: thêm ${summary.createdCount + summary.reactivatedCount}, hủy ${summary.cancelledCount}.`,
        );
        refreshAttendance();
      }
    } catch (error) {
      setReconcileError(error instanceof Error ? error.message : "Không thể tính lại lỗi tự động.");
    } finally {
      setReconcilePending(false);
    }
  }

  function reloadConflict(businessDate: string) {
    replaceDay(businessDate, (day) =>
      day.conflictRecord ? rowFromRecord(day, day.conflictRecord) : day,
    );
  }

  function mergeConflict(businessDate: string) {
    const day = daysRef.current.find((candidate) => candidate.businessDate === businessDate);
    if (!day?.conflictRecord) return;
    const merged: EditableDay = {
      ...day,
      record: day.conflictRecord,
      saveState: "dirty",
      message: "Đã ghép thay đổi cục bộ lên phiên bản mới nhất.",
      conflictRecord: null,
    };
    replaceDay(businessDate, () => merged);
    setBatchSaveState("idle");
    setBatchMessage(null);
  }

  return (
    <section className="flex min-w-0 max-w-full flex-col xl:-my-5 xl:h-[calc(100dvh-3.8125rem)] xl:min-h-[34rem] xl:pt-4">
      <div className="flex flex-none flex-wrap items-end gap-x-4 gap-y-3">
        <h1 className="w-full text-[1.75rem] font-bold leading-10 tracking-tight xl:w-auto">
          Chấm công
        </h1>
        <label className="grid min-w-0 flex-1 basis-40 gap-1 text-[0.8125rem] text-slate-500 md:max-w-56 xl:max-w-44 2xl:max-w-64">
          Cơ sở
          <select
            aria-label="Chọn cơ sở"
            className="h-11 text-[0.9375rem] font-medium text-slate-900"
            disabled={optionsLoading || branches.length === 0}
            onChange={(event) => void changeBranch(event.target.value)}
            value={branchId}
          >
            {branches.length === 0 ? <option value="">Chưa có cơ sở</option> : null}
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.code} — {branch.name}
                {branch.isActive ? "" : " (Ngừng hoạt động)"}
              </option>
            ))}
          </select>
        </label>
        <div className="flex min-w-0 flex-[2] basis-72 items-end gap-1.5 md:max-w-md xl:basis-80">
          <label className="grid min-w-0 flex-1 gap-1 text-[0.8125rem] text-slate-500">
            {staffIndex >= 0 ? `Nhân viên (${staffIndex + 1}/${staff.length})` : "Nhân viên"}
            <select
              aria-label="Chọn nhân viên"
              className="h-11 w-full text-[0.9375rem] font-medium text-slate-900"
              disabled={optionsLoading || staff.length === 0}
              onChange={(event) => void changeStaff(event.target.value)}
              value={staffId}
            >
              {staff.length === 0 ? <option value="">Chưa có nhân viên Live</option> : null}
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.fullName}, {person.staffCode}
                </option>
              ))}
            </select>
          </label>
          {([-1, 1] as const).map((step) => {
            const target = staffIndex < 0 ? undefined : staff[staffIndex + step];
            return (
              <button
                aria-label={step < 0 ? "Nhân viên trước" : "Nhân viên sau"}
                className="grid size-11 shrink-0 place-items-center rounded-lg border border-slate-300 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                disabled={!target || optionsLoading || isAnySaving}
                key={step}
                onClick={() => target && void changeStaff(target.id)}
                title={target?.fullName}
                type="button"
              >
                <svg aria-hidden className="size-4" fill="none" viewBox="0 0 16 16">
                  <path
                    d={step < 0 ? "M10 3 5 8l5 5" : "m6 3 5 5-5 5"}
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.8"
                  />
                </svg>
              </button>
            );
          })}
        </div>
        <label className="grid w-40 gap-1 text-[0.8125rem] text-slate-500">
          Tháng
          <input
            aria-label="Chọn tháng"
            className="h-11 text-[0.9375rem] font-medium text-slate-900"
            disabled={optionsLoading}
            onChange={(event) => void changeMonth(event.target.value)}
            type="month"
            value={month}
          />
        </label>
        <div className="flex flex-wrap gap-2.5 md:ml-auto">
          <Button
            className="min-h-11 whitespace-nowrap"
            disabled={machineImportBlockedReason !== null}
            onClick={openMachineImport}
            title={machineImportBlockedReason ?? "Nhập giờ vào, giờ ra từ file XLSX"}
            type="button"
            variant="secondary"
          >
            Nhập từ máy chấm công
          </Button>
          <Button
            className="min-h-11 whitespace-nowrap"
            disabled={!dataset || loading || optionsLoading || isAnySaving || reconcilePending}
            onClick={printAttendance}
            title={
              pendingCount > 0 || conflictCount > 0
                ? "Hãy lưu toàn bộ thay đổi trước khi in"
                : "Mở phiếu chấm công đã lưu trong tab mới"
            }
            type="button"
            variant="secondary"
          >
            In phiếu
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-none flex-wrap items-center justify-between gap-x-5 gap-y-2 text-sm">
        <p className="text-slate-500">
          {dataset ? (
            <>
              Mã máy chấm công:{" "}
              <strong className="text-slate-900">{attendanceMachineCode ?? "chưa có"}</strong>
              {attendanceMachineCode ? null : (
                <>
                  {" "}
                  <a className="font-medium text-brand-700 underline" href="/staff">
                    Cập nhật trong hồ sơ nhân viên
                  </a>
                </>
              )}
            </>
          ) : staffId ? (
            "Đang chuẩn bị dữ liệu…"
          ) : (
            "Cơ sở này chưa có nhân viên Live trong tháng đã chọn."
          )}
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 max-md:[&>*]:min-h-11 max-md:[&>*]:items-center max-md:[&>a]:flex">
          {staffId ? (
            <>
              <button
                className="font-medium text-brand-700 underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={
                  reconcilePending ||
                  pendingCount > 0 ||
                  conflictCount > 0 ||
                  isAnySaving ||
                  !dataset
                }
                onClick={() => void reconcileAutomaticViolations(true)}
                type="button"
              >
                {reconcilePending ? "Đang tính…" : "Tính lại lỗi tự động"}
              </button>
              <a
                className="font-medium text-brand-700 underline underline-offset-4"
                href={`/api/exports/employee-error-report?staffId=${encodeURIComponent(staffId)}&month=${encodeURIComponent(month)}`}
              >
                Tải báo cáo lỗi
              </a>
            </>
          ) : null}
          <div
            aria-label="Kiểu xem"
            className="flex overflow-hidden rounded-lg border border-slate-300"
            role="group"
          >
            {(
              [
                ["daily", "Nhập theo ngày"],
                ["monthly", "Lưới tháng"],
              ] as const
            ).map(([value, label]) => (
              <button
                aria-pressed={view === value}
                className={`min-h-8 px-3 font-medium ${
                  view === value ? "bg-brand-100 text-brand-800" : "hover:bg-slate-100"
                }`}
                key={value}
                onClick={() => setView(value)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {reconcileError ? (
        <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {reconcileError}
        </div>
      ) : null}
      {automaticWarnings.length > 0 ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <strong className="block">
            Chưa thể tính đủ lỗi tự động cho {automaticWarnings.length} ngày
          </strong>
          <span>
            Hãy mở menu Nhân viên, thiết lập ca có hiệu lực cho các ngày:{" "}
            {[...new Set(automaticWarnings.map((warning) => warning.businessDate))]
              .map((date) => date.split("-").reverse().join("/"))
              .join(", ")}
            .
          </span>
        </div>
      ) : null}

      {optionsError ? (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-5 text-rose-800">
          {optionsError}
        </div>
      ) : optionsLoading || (loading && days.length === 0) ? (
        <div
          aria-live="polite"
          className="mt-4 flex min-h-0 flex-1 items-center justify-center rounded-xl bg-slate-50 p-8 text-center"
        >
          Đang tải hồ sơ tháng…
        </div>
      ) : permissionDenied ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
          Bạn không có quyền xem nhân viên hoặc cơ sở này.
        </div>
      ) : loadError ? (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-5 text-rose-800">
          {loadError}
        </div>
      ) : days.length === 0 ? (
        <div className="mt-4 flex min-h-0 flex-1 items-center justify-center rounded-xl bg-slate-50 p-8 text-center text-slate-500">
          Chưa có nhân viên Live hợp lệ để nhập chấm công trong cơ sở và tháng này.
        </div>
      ) : view === "monthly" ? (
        <div
          className="attendance-grid-scroll isolate mt-2 min-h-0 min-w-0 flex-1 overflow-auto overscroll-x-contain"
          data-testid="attendance-grid-scroll"
        >
          <table className="attendance-table min-w-max text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-50 min-w-52 bg-white shadow-[4px_0_6px_-4px_rgba(15,23,42,0.35)]">
                  Nhân viên
                </th>
                {days.map((day) => (
                  <th className="min-w-20 text-center" key={day.businessDate}>
                    {day.businessDate.slice(8, 10)}
                    <span className="block text-xs font-normal text-slate-500">
                      {weekdayShortLabels[day.dayOfWeek]}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th className="sticky left-0 z-10 bg-white text-left">{dataset?.staff.fullName}</th>
                {days.map((day) => (
                  <td
                    className="text-center"
                    key={day.businessDate}
                    title={day.message ?? undefined}
                  >
                    <span className="block font-medium">{day.workUnits}</span>
                    {day.penaltyAmount !== "0" ? (
                      <span className="block text-xs font-medium text-rose-700">
                        Phạt{" "}
                        {new Intl.NumberFormat("vi-VN").format(
                          penaltyDraftValue(day.penaltyAmount),
                        )}
                      </span>
                    ) : null}
                    {day.record && day.record.dailyReward.amount !== "0" ? (
                      <span className="block text-xs font-medium text-brand-700">
                        Thưởng{" "}
                        {new Intl.NumberFormat("vi-VN").format(
                          BigInt(day.record.dailyReward.amount),
                        )}
                      </span>
                    ) : null}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div
          className="attendance-grid-scroll isolate mt-2 min-h-0 min-w-0 flex-1 overflow-auto overscroll-x-contain"
          data-testid="attendance-grid-scroll"
        >
          <table className="attendance-table min-w-[1180px] text-sm">
            <thead>
              <tr>
                <th className="left-0 !z-30 w-28 min-w-28 text-left">Ngày</th>
                <th className="w-28 min-w-28 text-left">Giờ vào</th>
                <th className="w-28 min-w-28 text-left">Giờ ra</th>
                <th className="w-20 min-w-20 text-right">Live</th>
                <th className="w-20 min-w-20 text-right">Tăng ca</th>
                <th className="w-20 min-w-20 text-right">Công</th>
                <th className="w-32 min-w-32 text-right">{revenueLabel}</th>
                <th className="w-28 min-w-28 text-right">Thưởng</th>
                <th className="w-40 min-w-36 text-left">Lỗi</th>
                <th className="w-32 min-w-32 text-right">Tiền phạt</th>
                <th className="min-w-40 text-left">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day, rowIndex) => {
                const disabled = loading || day.saveState === "saving";
                const rowBackground = day.dayOfWeek === 0 ? "bg-slate-100" : "bg-white";
                const changed = changedFields(day);
                const grid = (column: number) => ({
                  "data-grid-row": rowIndex,
                  "data-grid-col": column,
                  onKeyDown: (event: KeyboardEvent<HTMLElement>) =>
                    moveGridFocus(event, rowIndex, column),
                });
                return (
                  <tr className={rowBackground} key={day.businessDate}>
                    <th
                      className={`sticky left-0 z-10 ${rowBackground} text-left font-semibold`}
                      data-testid="sticky-business-date"
                      title={displayDate(day.businessDate)}
                    >
                      <span className="mr-1.5 inline-block w-6 font-normal text-slate-500">
                        {weekdayShortLabels[day.dayOfWeek]}
                      </span>
                      {displayDate(day.businessDate).slice(0, 5)}
                      {saveLabels[day.saveState] ? (
                        <span
                          aria-live="polite"
                          className={`block text-xs ${
                            day.saveState === "saving" ? "text-slate-500" : "text-rose-700"
                          }`}
                        >
                          {saveLabels[day.saveState]}
                        </span>
                      ) : null}
                    </th>
                    <td>
                      <input
                        {...grid(0)}
                        data-changed={changed.has("checkInTime") || undefined}
                        aria-label={`Giờ vào ${day.businessDate}`}
                        disabled={disabled}
                        onChange={(event) =>
                          updateField(day.businessDate, "checkInTime", event.target.value)
                        }
                        type="time"
                        value={day.checkInTime}
                      />
                    </td>
                    <td>
                      <input
                        {...grid(1)}
                        data-changed={changed.has("checkOutTime") || undefined}
                        aria-label={`Giờ ra ${day.businessDate}`}
                        disabled={disabled}
                        onChange={(event) =>
                          updateField(day.businessDate, "checkOutTime", event.target.value)
                        }
                        type="time"
                        value={day.checkOutTime}
                      />
                    </td>
                    <td>
                      <input
                        {...grid(2)}
                        data-changed={changed.has("actualLiveDuration") || undefined}
                        aria-label={`Live thực tế ${day.businessDate}`}
                        aria-invalid={
                          durationInputError(day.actualLiveDuration) ? "true" : undefined
                        }
                        className="text-right"
                        disabled={disabled}
                        inputMode="numeric"
                        maxLength={5}
                        onChange={(event) =>
                          updateDurationField(
                            day.businessDate,
                            "actualLiveDuration",
                            event.target.value,
                          )
                        }
                        onBlur={() =>
                          normalizeDurationField(day.businessDate, "actualLiveDuration")
                        }
                        pattern="\d{1,2}:[0-5]\d"
                        placeholder="HH:mm"
                        title="Thời lượng HH:mm, ví dụ 02:30"
                        type="text"
                        value={day.actualLiveDuration}
                      />
                      {durationInputError(day.actualLiveDuration) ? (
                        <span className="mt-1 block max-w-32 whitespace-normal break-words text-xs text-rose-700 [overflow-wrap:anywhere]">
                          {durationInputError(day.actualLiveDuration)}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <input
                        {...grid(3)}
                        data-changed={changed.has("overtimeDuration") || undefined}
                        aria-label={`Tăng ca ${day.businessDate}`}
                        aria-invalid={durationInputError(day.overtimeDuration) ? "true" : undefined}
                        className="text-right"
                        disabled={disabled}
                        inputMode="numeric"
                        maxLength={5}
                        onChange={(event) =>
                          updateDurationField(
                            day.businessDate,
                            "overtimeDuration",
                            event.target.value,
                          )
                        }
                        onBlur={() => normalizeDurationField(day.businessDate, "overtimeDuration")}
                        pattern="\d{1,2}:[0-5]\d"
                        placeholder="HH:mm"
                        title="Thời lượng HH:mm, ví dụ 01:30"
                        type="text"
                        value={day.overtimeDuration}
                      />
                      {durationInputError(day.overtimeDuration) ? (
                        <span className="mt-1 block max-w-32 whitespace-normal break-words text-xs text-rose-700 [overflow-wrap:anywhere]">
                          {durationInputError(day.overtimeDuration)}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <input
                        {...grid(4)}
                        data-changed={changed.has("workUnits") || undefined}
                        aria-label={`Số công ${day.businessDate}`}
                        className="text-right"
                        disabled={disabled}
                        min="0"
                        onChange={(event) =>
                          updateField(day.businessDate, "workUnits", event.target.value)
                        }
                        step="0.25"
                        type="number"
                        value={day.workUnits}
                      />
                    </td>
                    <td>
                      <IntegerInput
                        {...grid(5)}
                        data-changed={changed.has("revenueAmount") || undefined}
                        aria-label={`${revenueLabel} ${day.businessDate}`}
                        className="text-right"
                        disabled={disabled}
                        onValueChange={(nextValue) =>
                          updateField(day.businessDate, "revenueAmount", nextValue)
                        }
                        value={day.revenueAmount}
                      />
                    </td>
                    <td
                      className="text-right"
                      title={
                        day.record?.dailyReward.matchedThreshold
                          ? `Đạt mốc ${formatNumber(BigInt(day.record.dailyReward.matchedThreshold))} xu`
                          : day.record?.dailyReward.status === "NO_ACTIVE_RULE"
                            ? "Chưa có quy định thưởng cho ngày này"
                            : "Chưa đạt mốc thưởng"
                      }
                    >
                      {day.record && day.record.dailyReward.amount !== "0" ? (
                        <span className="font-semibold text-brand-700">
                          {displayMoney(day.record.dailyReward.amount)}
                        </span>
                      ) : (
                        <span className="text-slate-400">–</span>
                      )}
                    </td>
                    <td>
                      <AttendanceViolations
                        activePenaltyTotal={day.calculatedPenaltyTotal}
                        attendanceId={day.record?.id ?? null}
                        businessDate={day.businessDate}
                        canOverrideAmount={canOverridePenalty}
                        disabledReason={violationInteractionBlockedReason}
                        onChanged={refreshAttendance}
                        violations={day.violations}
                      />
                    </td>
                    <td className="text-right">
                      {canOverridePenalty ? (
                        <div className="flex flex-col items-end gap-0.5">
                          <IntegerInput
                            {...grid(6)}
                            data-changed={changed.has("penaltyAmount") || undefined}
                            aria-label={`Tiền phạt ngày ${displayDate(day.businessDate)}`}
                            className={`text-right ${
                              day.penaltyAmount === "0"
                                ? "text-slate-500"
                                : "font-semibold text-rose-700"
                            }`}
                            disabled={disabled}
                            onValueChange={(nextValue) =>
                              updatePenaltyAmount(day.businessDate, nextValue)
                            }
                            title={`Tiền phạt dùng để tính tổng và in phiếu ngày ${displayDate(day.businessDate)}`}
                            value={day.penaltyAmount}
                          />
                          {day.penaltyOverridden ? (
                            <button
                              className="text-xs font-medium text-brand-700 underline"
                              disabled={disabled}
                              onClick={() => resetPenaltyToCalculated(day.businessDate)}
                              title={`Khôi phục mức tự tính từ lỗi: ${displayMoney(day.calculatedPenaltyTotal)}`}
                              type="button"
                            >
                              Dùng tổng lỗi ({displayMoney(day.calculatedPenaltyTotal)})
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <span
                          aria-label={`Tiền phạt ngày ${displayDate(day.businessDate)}: ${displayMoney(day.penaltyAmount)}`}
                          className={
                            day.penaltyAmount === "0"
                              ? "font-medium text-slate-500"
                              : "font-semibold text-rose-700"
                          }
                          title={`Tiền phạt hiện hành ngày ${displayDate(day.businessDate)}: ${displayMoney(day.penaltyAmount)}`}
                        >
                          {displayMoney(day.penaltyAmount)}
                        </span>
                      )}
                    </td>
                    <td>
                      <input
                        {...grid(7)}
                        data-changed={changed.has("note") || undefined}
                        aria-label={`Ghi chú ${day.businessDate}`}
                        disabled={disabled}
                        onChange={(event) =>
                          updateField(day.businessDate, "note", event.target.value)
                        }
                        value={day.note}
                      />
                      {day.message ? (
                        <span className="mt-1 block whitespace-normal break-words text-xs [overflow-wrap:anywhere]">
                          {day.message}
                        </span>
                      ) : null}
                      {day.saveState === "conflict" && day.conflictRecord ? (
                        <span className="mt-2 flex gap-2">
                          <button
                            className="text-brand-700 underline"
                            onClick={() => reloadConflict(day.businessDate)}
                            type="button"
                          >
                            Tải lại
                          </button>
                          <button
                            className="text-brand-700 underline"
                            onClick={() => mergeConflict(day.businessDate)}
                            type="button"
                          >
                            Ghép thay đổi
                          </button>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th className="left-0 !z-30 text-left" scope="row">
                  Cả tháng
                </th>
                <td colSpan={2} />
                <td className="text-right">{formatDurationMinutes(monthTotals.liveMinutes)}</td>
                <td className="text-right">{formatDurationMinutes(monthTotals.overtimeMinutes)}</td>
                <td className="text-right">{formatNumber(monthTotals.workUnits)}</td>
                <td className="text-right">{formatNumber(monthTotals.revenue)}</td>
                <td className="text-right text-brand-700">{formatNumber(dailyRewardTotal)} ₫</td>
                <td />
                <td className="text-right text-rose-700">{formatNumber(penaltyTotal)} ₫</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <div
        className={`sticky bottom-0 z-30 -mx-4 flex flex-none flex-wrap items-center justify-end gap-3 border-t px-4 py-2 sm:-mx-7 sm:px-7 ${
          pendingCount > 0 || conflictCount > 0
            ? "border-amber-300 bg-[#fff3c9]"
            : "border-slate-200 bg-white"
        }`}
      >
        <p
          aria-live="polite"
          className={`min-w-0 flex-1 basis-60 text-[0.9375rem] ${
            batchSaveState === "error" ? "font-medium text-rose-700" : ""
          }`}
        >
          {batchMessage ??
            (conflictCount > 0 ? (
              `Có ${conflictCount} ngày xung đột cần xử lý.`
            ) : pendingCount > 0 ? (
              <>
                <strong>{pendingCount} ngày chưa lưu:</strong> {pendingDates.slice(0, 6).join(", ")}
                {pendingCount > 6 ? ` và ${pendingCount - 6} ngày khác` : ""}
              </>
            ) : days.length > 0 ? (
              "Đã lưu tất cả thay đổi."
            ) : (
              ""
            ))}
        </p>
        {pendingCount > 0 || conflictCount > 0 ? (
          <Button
            className="min-h-11"
            disabled={isAnySaving}
            onClick={discardChanges}
            type="button"
            variant="secondary"
          >
            Bỏ thay đổi
          </Button>
        ) : null}
        <Button
          className="min-h-11 whitespace-nowrap"
          disabled={pendingCount === 0 || isAnySaving || optionsLoading || conflictCount > 0}
          onClick={() => void saveAll()}
          type="button"
        >
          {isAnySaving ? "Đang lưu…" : "Lưu thay đổi"}
        </Button>
      </div>

      <AttendanceMachineImportDialog
        attendanceMachineCode={attendanceMachineCode}
        branchId={branchId}
        branchName={
          selectedBranch ? `${selectedBranch.code} — ${selectedBranch.name}` : "Chưa chọn cơ sở"
        }
        month={month}
        onClose={() => setMachineImportOpen(false)}
        onImported={handleMachineImportComplete}
        open={machineImportOpen}
        staffId={staffId}
        staffName={
          selectedStaff
            ? `${selectedStaff.staffCode} — ${selectedStaff.fullName}`
            : "Chưa chọn nhân viên"
        }
      />

      {reconcilePreview ? (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-slate-950/40 p-3"
          role="presentation"
        >
          <div
            aria-label="Xác nhận tính lại lỗi tự động"
            aria-modal="true"
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"
            role="dialog"
          >
            <div className="border-b border-slate-200 p-5">
              <h3 className="text-lg font-semibold">Tính lại lỗi tự động tháng {month}</h3>
              <p className="mt-1 break-words text-sm text-slate-600 [overflow-wrap:anywhere]">
                Xem trước cho {dataset?.staff.fullName}. Dữ liệu chỉ thay đổi sau khi bạn xác nhận.
              </p>
            </div>
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <div className="rounded-xl bg-rose-50 p-4">
                <span className="block text-sm text-rose-700">Lỗi sẽ thêm/kích hoạt lại</span>
                <strong className="mt-1 block text-2xl text-rose-900">
                  {reconcilePreview.createdCount + reconcilePreview.reactivatedCount}
                </strong>
              </div>
              <div className="rounded-xl bg-brand-50 p-4">
                <span className="block text-sm text-brand-700">Lỗi sẽ hủy</span>
                <strong className="mt-1 block text-2xl text-brand-900">
                  {reconcilePreview.cancelledCount}
                </strong>
              </div>
              <div className="rounded-xl bg-slate-50 p-4 sm:col-span-2">
                <span className="block text-sm text-slate-600">Không thay đổi</span>
                <strong className="mt-1 block text-xl text-slate-900">
                  {reconcilePreview.unchangedCount}
                </strong>
              </div>
              {reconcilePreview.missingScheduleCount > 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 sm:col-span-2">
                  <strong className="block text-amber-900">
                    Thiếu ca làm: {reconcilePreview.missingScheduleCount} ngày
                  </strong>
                  <span className="mt-1 block text-sm text-amber-800">
                    Thiết lập ca hiệu lực trong menu Nhân viên trước khi áp dụng để tránh bỏ sót lỗi
                    đi muộn hoặc thiếu Live.
                  </span>
                </div>
              ) : null}
            </div>
            <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 p-4">
              <Button
                disabled={reconcilePending}
                onClick={() => setReconcilePreview(null)}
                type="button"
                variant="secondary"
              >
                Đóng
              </Button>
              <Button
                disabled={reconcilePending}
                onClick={() => void reconcileAutomaticViolations(false)}
                type="button"
              >
                {reconcilePending ? "Đang áp dụng…" : "Xác nhận áp dụng"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
