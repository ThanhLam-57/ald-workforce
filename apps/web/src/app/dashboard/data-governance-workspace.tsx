"use client";

import type {
  AdminUserDto,
  AuditLogDto,
  DataExportJobDto,
  ImportJobDto,
  ImportTemplateDefinitionDto,
  PayrollPeriodDto,
} from "@ald/contracts";
import { Button, buttonClassName } from "@ald/ui";
import { useCallback, useEffect, useMemo, useState } from "react";

import { auditActionLabels, auditEntityLabels } from "./audit-labels";
import { displayMonth, ErrorNote, FilterField, PageToolbar, payrollStatusLabel } from "./page-ui";

type BranchOption = Readonly<{ id: string; code: string; name: string }>;

type ApiEnvelope<T> = Readonly<{
  data?: T;
  error?: Readonly<{ message?: string }>;
}>;

const exportLabels = {
  EMPLOYEE_ERROR_REPORT: "Báo lỗi nhân viên",
  BRANCH_MONTHLY: "Báo cáo tháng cơ sở",
  PAYSLIP: "Phiếu lương",
  COMPANY_MONTHLY: "Báo cáo tháng công ty",
  AUDIT: "Nhật ký thay đổi",
} as const;

function byLabel(labels: Readonly<Record<string, string>>): readonly [string, string][] {
  return Object.entries(labels).sort(([, left], [, right]) => left.localeCompare(right, "vi"));
}

const sortedActions = byLabel(auditActionLabels);
const sortedEntities = byLabel(auditEntityLabels);

function currentBusinessMonth(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" })
    .format(new Date())
    .slice(0, 7);
}

/** Danh sách người để lọc nhật ký theo tên thay vì phải dán mã tài khoản. */
async function loadAllUsers(): Promise<readonly AdminUserDto[]> {
  const users: AdminUserDto[] = [];
  for (let page = 1; ; page += 1) {
    const result = await api<{ items: readonly AdminUserDto[]; total: number }>(
      `/api/administration/users?showHidden=true&pageSize=100&page=${page}`,
    );
    users.push(...result.items);
    if (result.items.length === 0 || users.length >= result.total) break;
  }
  return users.sort((left, right) => left.name.localeCompare(right.name, "vi"));
}

function dayEndExclusive(value: string): string {
  const start = new Date(`${value}T00:00:00+07:00`);
  return new Date(start.getTime() + 86_400_000).toISOString();
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const payload = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || payload.data === undefined) {
    throw new Error(payload.error?.message ?? "Yêu cầu không thành công.");
  }
  return payload.data;
}

async function checksumBase64(file: File): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function dateTime(value: string | null): string {
  return value
    ? new Intl.DateTimeFormat("vi-VN", {
        timeZone: "Asia/Ho_Chi_Minh",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(value))
    : "–";
}

const jobStatusLabels: Readonly<
  Record<ImportJobDto["status"] | DataExportJobDto["status"], string>
> = {
  PENDING_UPLOAD: "Chờ tải lên",
  UPLOADED: "Đã tải lên",
  VALIDATING: "Đang kiểm tra",
  VALIDATED: "Đã kiểm tra",
  COMMITTING: "Đang ghi",
  SUCCEEDED: "Hoàn tất",
  FAILED: "Bị lỗi",
  EXPIRED: "Hết hạn",
  SUPERSEDED: "Đã thay thế",
  QUEUED: "Đang chờ",
  RUNNING: "Đang tạo",
};

function StatusBadge({ value }: { value: keyof typeof jobStatusLabels }) {
  const tone =
    value === "FAILED"
      ? "bg-rose-100 text-rose-800"
      : value === "EXPIRED" || value === "SUPERSEDED"
        ? "bg-slate-100 text-slate-600"
        : value === "SUCCEEDED" || value === "VALIDATED"
          ? "bg-brand-100 text-brand-800"
          : "bg-amber-100 text-amber-900";
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-[0.8125rem] font-semibold ${tone}`}
    >
      {jobStatusLabels[value]}
    </span>
  );
}

function auditValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "–";
  return typeof value === "string" ? value : JSON.stringify(value);
}

const sectionHeading = "border-b-2 border-brand-700 pb-2 text-lg font-semibold";
const tableClass = "attendance-table attendance-table-roomy text-left text-sm";

export function DataGovernanceWorkspace({
  branches,
  isGeneralManager,
}: {
  branches: readonly BranchOption[];
  isGeneralManager: boolean;
}) {
  const [templates, setTemplates] = useState<readonly ImportTemplateDefinitionDto[]>([]);
  const [imports, setImports] = useState<readonly ImportJobDto[]>([]);
  const [currentImport, setCurrentImport] = useState<ImportJobDto | null>(null);
  const [template, setTemplate] = useState<ImportJobDto["template"]>("ATTENDANCE_LIVE");
  const [branchId, setBranchId] = useState(branches[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const [exports, setExports] = useState<readonly DataExportJobDto[]>([]);
  const [exportTemplate, setExportTemplate] =
    useState<DataExportJobDto["template"]>("BRANCH_MONTHLY");
  const [exportFormat, setExportFormat] = useState<"XLSX" | "CSV">("XLSX");
  const [month, setMonth] = useState(currentBusinessMonth);
  const [staffId, setStaffId] = useState("");
  const [payrollPeriodId, setPayrollPeriodId] = useState("");
  const [payrollPeriods, setPayrollPeriods] = useState<readonly PayrollPeriodDto[]>([]);
  const [exportBranchId, setExportBranchId] = useState(branches[0]?.id ?? "");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [audits, setAudits] = useState<readonly AuditLogDto[] | null>(null);
  const [auditUsers, setAuditUsers] = useState<readonly AdminUserDto[]>([]);
  const [auditActor, setAuditActor] = useState("");
  const [auditAction, setAuditAction] = useState("");
  const [auditEntity, setAuditEntity] = useState("");
  const [auditEntityId, setAuditEntityId] = useState("");
  const [auditBranchId, setAuditBranchId] = useState("");
  const [auditFrom, setAuditFrom] = useState("");
  const [auditTo, setAuditTo] = useState("");
  const [auditError, setAuditError] = useState<string | null>(null);

  const currentDefinition = useMemo(
    () => templates.find((item) => item.template === currentImport?.template),
    [currentImport?.template, templates],
  );
  const selectedPayrollPeriod = useMemo(
    () => payrollPeriods.find((period) => period.id === payrollPeriodId),
    [payrollPeriodId, payrollPeriods],
  );

  const loadImports = useCallback(async () => {
    setImports(await api<readonly ImportJobDto[]>("/api/imports?limit=20"));
  }, []);

  const loadExports = useCallback(async () => {
    setExports(await api<readonly DataExportJobDto[]>("/api/export-center?limit=20"));
  }, []);

  const loadAudits = useCallback(async () => {
    if (!isGeneralManager) return;
    const search = new URLSearchParams({ limit: "40" });
    if (auditActor) search.set("actorUserId", auditActor);
    if (auditAction) search.set("action", auditAction);
    if (auditEntity) search.set("entityType", auditEntity);
    if (auditEntityId) search.set("entityId", auditEntityId);
    if (auditBranchId) search.set("branchId", auditBranchId);
    if (auditFrom) search.set("from", new Date(`${auditFrom}T00:00:00+07:00`).toISOString());
    if (auditTo) search.set("to", dayEndExclusive(auditTo));
    try {
      setAuditError(null);
      const result = await api<{ items: readonly AuditLogDto[] }>(`/api/audit?${search}`);
      setAudits(result.items);
    } catch (error) {
      setAuditError(error instanceof Error ? error.message : "Không thể tải nhật ký.");
    }
  }, [
    auditAction,
    auditActor,
    auditBranchId,
    auditEntity,
    auditEntityId,
    auditFrom,
    auditTo,
    isGeneralManager,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Promise.all([
        api<readonly ImportTemplateDefinitionDto[]>("/api/imports/templates").then(setTemplates),
        loadImports(),
        loadExports(),
      ])
        .catch((error: unknown) => {
          setImportError(error instanceof Error ? error.message : "Không thể tải dữ liệu.");
        })
        .finally(() => setLoaded(true));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadExports, loadImports]);

  useEffect(() => {
    if (!isGeneralManager) return;
    let active = true;
    void loadAllUsers()
      .then((users) => {
        if (active) setAuditUsers(users);
      })
      .catch((error: unknown) => {
        if (active) {
          setAuditError(
            error instanceof Error ? error.message : "Không thể tải danh sách người thực hiện.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [isGeneralManager]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadAudits(), 0);
    return () => window.clearTimeout(timer);
  }, [loadAudits]);

  useEffect(() => {
    if (!exports.some((job) => job.status === "QUEUED" || job.status === "RUNNING")) return;
    const timer = window.setInterval(() => void loadExports(), 3_000);
    return () => window.clearInterval(timer);
  }, [exports, loadExports]);

  useEffect(() => {
    if (!isGeneralManager || exportTemplate !== "PAYSLIP") return;
    const timer = window.setTimeout(() => {
      void api<readonly PayrollPeriodDto[]>(`/api/payroll/periods?month=${month}`)
        .then((periods) => {
          setPayrollPeriods(periods);
          const selected = periods[0];
          setPayrollPeriodId(selected?.id ?? "");
          setStaffId(selected?.entries[0]?.staff.id ?? "");
        })
        .catch((error: unknown) =>
          setExportError(error instanceof Error ? error.message : "Không thể tải bảng lương."),
        );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [exportTemplate, isGeneralManager, month]);

  function selectImport(job: ImportJobDto) {
    setCurrentImport(job);
    setMapping({ ...job.mapping });
  }

  async function uploadImport() {
    if (!file) {
      setImportError("Hãy chọn file Excel hoặc CSV.");
      return;
    }
    setImportBusy(true);
    setImportError(null);
    try {
      const checksumSha256 = await checksumBase64(file);
      const mimeType = file.name.toLowerCase().endsWith(".csv")
        ? "text/csv"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      const created = await api<{
        job: ImportJobDto;
        duplicate: boolean;
        upload: Readonly<{ url: string; headers: Readonly<Record<string, string>> }> | null;
      }>("/api/imports/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          template,
          idempotencyKey: `${template}:${checksumSha256}`,
          originalFileName: file.name,
          mimeType,
          sizeBytes: file.size,
          checksumSha256,
          branchId: branchId || null,
        }),
      });
      let job = created.job;
      if (created.upload) {
        job = await api<ImportJobDto>(created.upload.url, {
          method: "PUT",
          headers: { ...created.upload.headers },
          body: file,
        });
      }
      selectImport(job);
      await loadImports();
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Không thể tải file lên.");
    } finally {
      setImportBusy(false);
    }
  }

  async function previewImport() {
    if (!currentImport) return;
    setImportBusy(true);
    setImportError(null);
    try {
      const job = await api<ImportJobDto>(`/api/imports/${currentImport.id}/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mapping, dryRun: true }),
      });
      selectImport(job);
      await loadImports();
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Không thể kiểm tra file.");
    } finally {
      setImportBusy(false);
    }
  }

  async function commitImport() {
    if (!currentImport) return;
    setImportBusy(true);
    setImportError(null);
    try {
      const job = await api<ImportJobDto>(`/api/imports/${currentImport.id}/commit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      selectImport(job);
      await Promise.all([loadImports(), loadAudits()]);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Không thể ghi dữ liệu.");
    } finally {
      setImportBusy(false);
    }
  }

  async function createExport() {
    setExportBusy(true);
    setExportError(null);
    try {
      await api<DataExportJobDto>("/api/export-center", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          template: exportTemplate,
          format: exportFormat,
          branchId:
            exportTemplate === "BRANCH_MONTHLY" || exportTemplate === "EMPLOYEE_ERROR_REPORT"
              ? exportBranchId
              : null,
          month: exportTemplate === "AUDIT" || exportTemplate === "PAYSLIP" ? undefined : month,
          staffId: exportTemplate === "PAYSLIP" ? staffId : null,
          payrollPeriodId: exportTemplate === "PAYSLIP" ? payrollPeriodId : null,
          auditFilters:
            exportTemplate === "AUDIT"
              ? {
                  actorUserId: auditActor || undefined,
                  branchId: auditBranchId || undefined,
                  action: auditAction || undefined,
                  entityType: auditEntity || undefined,
                  entityId: auditEntityId || undefined,
                  from: auditFrom
                    ? new Date(`${auditFrom}T00:00:00+07:00`).toISOString()
                    : undefined,
                  to: auditTo ? dayEndExclusive(auditTo) : undefined,
                }
              : undefined,
        }),
      });
      await loadExports();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Không thể tạo file.");
    } finally {
      setExportBusy(false);
    }
  }

  async function downloadExport(id: string) {
    try {
      const result = await api<{ url: string }>(`/api/export-center/${id}/download`);
      window.location.assign(result.url);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Không thể tải file.");
    }
  }

  const needsExportBranch =
    exportTemplate === "BRANCH_MONTHLY" || exportTemplate === "EMPLOYEE_ERROR_REPORT";
  const exportReady =
    exportTemplate === "AUDIT" ||
    (Boolean(month) &&
      (!needsExportBranch || Boolean(exportBranchId)) &&
      (exportTemplate !== "PAYSLIP" || Boolean(payrollPeriodId && staffId)));
  const importLabels = new Map(templates.map((item) => [item.template, item.label]));

  return (
    <div className="min-w-0">
      <PageToolbar title="Nhập, xuất dữ liệu và nhật ký" />

      <section aria-labelledby="import-title" className="mt-5">
        <h2 className={sectionHeading} id="import-title">
          Nhập dữ liệu từ file
        </h2>
        <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-3">
          <FilterField className="basis-52 md:max-w-64" label="Loại dữ liệu">
            <select
              value={template}
              onChange={(event) => setTemplate(event.target.value as ImportJobDto["template"])}
            >
              {templates.map((item) => (
                <option key={item.template} value={item.template}>
                  {item.label}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField className="basis-52 md:max-w-72" label="Cơ sở">
            <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
              {isGeneralManager ? <option value="">Toàn công ty hoặc theo file</option> : null}
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code} — {branch.name}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField
            className="basis-full md:max-w-96 md:basis-72"
            label="File Excel hoặc CSV, tối đa 20 MB"
          >
            <input
              accept=".xlsx,.csv"
              className="py-2"
              type="file"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </FilterField>
          <Button
            className="min-h-11"
            disabled={importBusy || !file}
            onClick={() => void uploadImport()}
            type="button"
          >
            {importBusy ? "Đang xử lý…" : "Tải lên và đọc file"}
          </Button>
        </div>
        {importError ? <ErrorNote>{importError}</ErrorNote> : null}

        {currentImport ? (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="break-words font-semibold [overflow-wrap:anywhere]">
                {currentImport.originalFileName}
              </h3>
              <StatusBadge value={currentImport.status} />
              <span className="text-sm text-slate-600">{currentImport.totalRows} dòng</span>
            </div>
            {currentDefinition && currentImport.sourceHeaders.length > 0 ? (
              <fieldset className="mt-3">
                <legend className="text-sm text-slate-600">
                  Chọn cột trong file ứng với từng thông tin. Mục có dấu * là bắt buộc.
                </legend>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {currentDefinition.fields.map((target) => (
                    <FilterField
                      className=""
                      key={target.key}
                      label={`${target.label}${target.required ? " *" : ""}`}
                    >
                      <select
                        value={mapping[target.key] ?? ""}
                        onChange={(event) =>
                          setMapping((value) => ({ ...value, [target.key]: event.target.value }))
                        }
                      >
                        <option value="">Không lấy cột này</option>
                        {currentImport.sourceHeaders.map((header) => (
                          <option key={header} value={header}>
                            {header}
                          </option>
                        ))}
                      </select>
                    </FilterField>
                  ))}
                </div>
              </fieldset>
            ) : null}
            {currentImport.status === "VALIDATED" ? (
              <p className="mt-3 text-sm">
                {currentImport.validRows} dòng hợp lệ, {currentImport.errorRows} dòng lỗi.
                {currentImport.errorRows > 0 ? " Cần sửa hết dòng lỗi mới ghi được." : ""}
              </p>
            ) : null}
            {currentImport.errors.length > 0 ? (
              <ul className="mt-3 max-h-48 overflow-auto border-y border-slate-200 text-sm">
                {currentImport.errors.slice(0, 20).map((item) => (
                  <li className="border-b border-slate-100 py-1.5 last:border-0" key={item.id}>
                    Trang {item.sheetName}, dòng {item.rowNumber}, cột {item.columnName}:{" "}
                    {item.message}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2.5">
              <Button
                disabled={importBusy}
                onClick={() => void previewImport()}
                type="button"
                variant="secondary"
              >
                Kiểm tra thử
              </Button>
              <Button
                disabled={
                  importBusy || currentImport.status !== "VALIDATED" || currentImport.errorRows > 0
                }
                onClick={() => void commitImport()}
                type="button"
              >
                Ghi vào hệ thống
              </Button>
              {currentImport.errorRows > 0 ? (
                <a
                  className={buttonClassName({ variant: "secondary" })}
                  href={`/api/imports/${currentImport.id}/errors`}
                >
                  Tải danh sách {currentImport.errorRows} dòng lỗi
                </a>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="mt-5 max-w-full overflow-x-auto">
          <table className={`${tableClass} min-w-[44rem]`}>
            <caption className="sr-only">Các lượt nhập gần đây</caption>
            <thead>
              <tr>
                <th scope="col">File đã nhập gần đây</th>
                <th scope="col">Loại dữ liệu</th>
                <th scope="col">Trạng thái</th>
                <th className="text-right" scope="col">
                  Dòng đã ghi
                </th>
                <th scope="col">Lúc tải lên</th>
              </tr>
            </thead>
            <tbody>
              {imports.map((job) => (
                <tr key={job.id}>
                  <td>
                    <button
                      className="break-words text-left font-semibold text-brand-700 hover:underline"
                      onClick={() => selectImport(job)}
                      type="button"
                    >
                      {job.originalFileName}
                    </button>
                  </td>
                  <td>
                    {importLabels.get(job.template) ??
                      (job.template === "ATTENDANCE_MACHINE" ? "Máy chấm công" : job.template)}
                  </td>
                  <td>
                    <StatusBadge value={job.status} />
                  </td>
                  <td className="text-right">
                    {job.committedRows}/{job.totalRows}
                  </td>
                  <td>{dateTime(job.createdAt)}</td>
                </tr>
              ))}
              {imports.length === 0 ? (
                <tr>
                  <td className="text-slate-500" colSpan={5}>
                    {loaded ? "Chưa nhập file nào." : "Đang tải…"}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="export-title" className="mt-10">
        <h2 className={sectionHeading} id="export-title">
          Xuất dữ liệu ra file
        </h2>
        <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-3">
          <FilterField className="basis-52 md:max-w-64" label="Nội dung">
            <select
              value={exportTemplate}
              onChange={(event) =>
                setExportTemplate(event.target.value as DataExportJobDto["template"])
              }
            >
              {Object.entries(exportLabels)
                .filter(([key]) =>
                  isGeneralManager
                    ? true
                    : ["EMPLOYEE_ERROR_REPORT", "BRANCH_MONTHLY"].includes(key),
                )
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </FilterField>
          {exportTemplate !== "AUDIT" ? (
            <FilterField className="basis-40 md:max-w-48" label="Tháng">
              <input
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
              />
            </FilterField>
          ) : null}
          {needsExportBranch ? (
            <FilterField className="basis-52 md:max-w-72" label="Cơ sở cần xuất">
              <select
                value={exportBranchId}
                onChange={(event) => setExportBranchId(event.target.value)}
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} — {branch.name}
                  </option>
                ))}
              </select>
            </FilterField>
          ) : null}
          {exportTemplate === "PAYSLIP" ? (
            <>
              <FilterField className="basis-52 md:max-w-72" label="Bảng lương">
                <select
                  value={payrollPeriodId}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    const next = payrollPeriods.find((period) => period.id === nextId);
                    setPayrollPeriodId(nextId);
                    setStaffId(next?.entries[0]?.staff.id ?? "");
                  }}
                >
                  <option value="">Chọn bảng lương</option>
                  {payrollPeriods.map((period) => (
                    <option key={period.id} value={period.id}>
                      {period.branch.code}, {displayMonth(period.month)}, bản {period.revision} (
                      {payrollStatusLabel(period.status).toLowerCase()})
                    </option>
                  ))}
                </select>
              </FilterField>
              <FilterField className="basis-52 md:max-w-72" label="Nhân viên">
                <select value={staffId} onChange={(event) => setStaffId(event.target.value)}>
                  <option value="">Chọn nhân viên</option>
                  {selectedPayrollPeriod?.entries.map((entry) => (
                    <option key={entry.staff.id} value={entry.staff.id}>
                      {entry.staff.staffCode} — {entry.staff.fullName}
                    </option>
                  ))}
                </select>
              </FilterField>
            </>
          ) : null}
          <FilterField className="basis-28 md:max-w-32" label="Loại file">
            <select
              value={exportFormat}
              onChange={(event) => setExportFormat(event.target.value as "XLSX" | "CSV")}
            >
              <option value="XLSX">Excel</option>
              <option value="CSV">CSV</option>
            </select>
          </FilterField>
          <Button
            className="min-h-11"
            disabled={exportBusy || !exportReady}
            onClick={() => void createExport()}
            type="button"
            variant="secondary"
          >
            {exportBusy ? "Đang gửi…" : "Tạo file"}
          </Button>
        </div>
        {exportTemplate === "AUDIT" ? (
          <p className="mt-2 text-sm text-slate-600">
            File lấy theo bộ lọc đang chọn ở phần Nhật ký thay đổi bên dưới.
          </p>
        ) : null}
        {exportError ? <ErrorNote>{exportError}</ErrorNote> : null}
        <div className="mt-5 max-w-full overflow-x-auto">
          <table className={`${tableClass} min-w-[44rem]`}>
            <caption className="sr-only">Các file đã tạo gần đây</caption>
            <thead>
              <tr>
                <th scope="col">File đã tạo gần đây</th>
                <th scope="col">Loại file</th>
                <th scope="col">Trạng thái</th>
                <th scope="col">Tải được đến</th>
                <th scope="col">Tải xuống</th>
              </tr>
            </thead>
            <tbody>
              {exports.map((job) => (
                <tr key={job.id}>
                  <td>{exportLabels[job.template]}</td>
                  <td>{job.format === "XLSX" ? "Excel" : "CSV"}</td>
                  <td>
                    <span className="flex items-center gap-2">
                      <StatusBadge value={job.status} />
                      {job.status === "RUNNING" ? `${job.progress}%` : null}
                    </span>
                  </td>
                  <td>{dateTime(job.expiresAt)}</td>
                  <td>
                    {job.status === "SUCCEEDED" ? (
                      <button
                        className="font-semibold text-brand-700 hover:underline"
                        onClick={() => void downloadExport(job.id)}
                        type="button"
                      >
                        Tải xuống
                      </button>
                    ) : job.errorMessage ? (
                      <span className="text-rose-700">{job.errorMessage}</span>
                    ) : (
                      "–"
                    )}
                  </td>
                </tr>
              ))}
              {exports.length === 0 ? (
                <tr>
                  <td className="text-slate-500" colSpan={5}>
                    {loaded ? "Chưa tạo file nào." : "Đang tải…"}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {isGeneralManager ? (
        <section aria-labelledby="audit-title" className="mt-10">
          <h2 className={sectionHeading} id="audit-title">
            Nhật ký thay đổi
          </h2>
          <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-3">
            <FilterField className="basis-52 md:max-w-64" label="Người thực hiện">
              <select value={auditActor} onChange={(event) => setAuditActor(event.target.value)}>
                <option value="">Tất cả</option>
                {auditUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField className="basis-52 md:max-w-64" label="Việc đã làm">
              <select value={auditAction} onChange={(event) => setAuditAction(event.target.value)}>
                <option value="">Tất cả</option>
                {sortedActions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField className="basis-52 md:max-w-60" label="Loại dữ liệu bị thay đổi">
              <select value={auditEntity} onChange={(event) => setAuditEntity(event.target.value)}>
                <option value="">Tất cả</option>
                {sortedEntities.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField className="basis-52 md:max-w-60" label="Cơ sở liên quan">
              <select
                value={auditBranchId}
                onChange={(event) => setAuditBranchId(event.target.value)}
              >
                <option value="">Tất cả</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} — {branch.name}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField className="basis-36 md:max-w-44" label="Từ ngày">
              <input
                type="date"
                value={auditFrom}
                onChange={(event) => setAuditFrom(event.target.value)}
              />
            </FilterField>
            <FilterField className="basis-36 md:max-w-44" label="Đến hết ngày">
              <input
                type="date"
                value={auditTo}
                onChange={(event) => setAuditTo(event.target.value)}
              />
            </FilterField>
            {auditEntityId ? (
              <Button
                className="min-h-11"
                onClick={() => setAuditEntityId("")}
                type="button"
                variant="secondary"
              >
                Bỏ lọc theo một bản ghi
              </Button>
            ) : null}
          </div>
          {auditError ? <ErrorNote>{auditError}</ErrorNote> : null}
          <div className="mt-4 border-t border-slate-200">
            {audits === null ? (
              auditError ? null : (
                <p className="py-3 text-sm text-slate-500">Đang tải nhật ký…</p>
              )
            ) : audits.length === 0 ? (
              <p className="py-3 text-sm text-slate-500">Không có thay đổi nào khớp bộ lọc.</p>
            ) : (
              audits.map((log) => (
                <details
                  className="min-w-0 border-b border-slate-200 py-3 [overflow-wrap:anywhere]"
                  key={log.id}
                >
                  <summary className="cursor-pointer break-words text-[0.9375rem]">
                    <span className="font-semibold">
                      {auditActionLabels[log.action] ?? log.action}
                    </span>
                    <span className="ml-2 text-sm text-slate-600">
                      {log.actor?.name ?? "Hệ thống"}, {dateTime(log.occurredAt)}
                    </span>
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                    Lý do: {log.reason}
                  </p>
                  {log.changes.length > 0 ? (
                    <div className="mt-2 max-w-full overflow-x-auto">
                      <table className={`${tableClass} min-w-[36rem]`}>
                        <thead>
                          <tr>
                            <th scope="col">Trường</th>
                            <th scope="col">Trước</th>
                            <th scope="col">Sau</th>
                          </tr>
                        </thead>
                        <tbody>
                          {log.changes.map((change) => (
                            <tr key={change.path}>
                              <td>{change.path}</td>
                              <td>{auditValue(change.before)}</td>
                              <td>{auditValue(change.after)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>
                      {auditEntityLabels[log.entityType] ?? log.entityType}, mã {log.entityId}
                    </span>
                    <button
                      className="font-semibold text-brand-700 hover:underline"
                      onClick={() => {
                        setAuditEntity(log.entityType);
                        setAuditEntityId(log.entityId);
                      }}
                      type="button"
                    >
                      Xem mọi thay đổi của bản ghi này
                    </button>
                  </p>
                </details>
              ))
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
