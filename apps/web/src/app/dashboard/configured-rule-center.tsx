"use client";

import type {
  ConfiguredRule,
  ConfiguredRuleComparisonDto,
  ConfiguredRuleSetDto,
  ConfiguredRuleType,
  ConfiguredRuleVersionDto,
  DailyRewardConfig,
  KpiTemplateConfig,
  LevelProposalDto,
  MonthlyLevelConfig,
  PerformanceLevelOptionDto,
  RuleImpactPreviewDto,
  SalaryConfig,
} from "@ald/contracts";
import { Button } from "@ald/ui";
import { useCallback, useEffect, useRef, useState } from "react";

import { IntegerInput } from "./integer-input";
import { displayDate, PageToolbar } from "./page-ui";

type ApiPayload = Readonly<{
  data?: unknown;
  error?: Readonly<{ message?: unknown }>;
}>;

const typeLabels: Readonly<Record<ConfiguredRuleType, string>> = {
  DAILY_REWARD_TIERS: "Thưởng ngày",
  MONTHLY_LEVEL_RULES: "Cấp bậc & thưởng tháng",
  SALARY_RULES: "Quy tắc lương",
  KPI_TEMPLATE: "Mẫu KPI",
};

const statusLabels = {
  DRAFT: "Bản nháp",
  SCHEDULED: "Đã lên lịch",
  ACTIVE: "Đang hiệu lực",
  RETIRED: "Đã kết thúc",
} as const;

const attendanceLabels = {
  DRAFT: "Chưa chốt",
  PRESENT: "Có mặt",
  ABSENT: "Vắng",
  LEAVE: "Nghỉ phép",
} as const;

const proposalLabels = {
  PENDING: "Chờ xác nhận",
  CONFIRMED: "Đã xác nhận",
  OVERRIDDEN: "Đã chọn bậc khác",
} as const;

/** Số từ máy chủ có thể có phần lẻ hoặc dấu âm; giữ nguyên chuỗi, chỉ thêm dấu phân cách. */
function numberText(value: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return value;
  const whole = new Intl.NumberFormat("vi-VN").format(BigInt(match[2] ?? "0"));
  return `${match[1]}${whole}${match[3] ? `,${match[3]}` : ""}`;
}

const inputClass =
  "min-h-10 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm disabled:bg-slate-100";

function currentMonth(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .slice(0, 7);
}

function today(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date());
}

function payloadError(payload: ApiPayload): string {
  return typeof payload.error?.message === "string"
    ? payload.error.message
    : "Không thể xử lý quy định.";
}

function DailyEditor({
  value,
  disabled,
  onChange,
}: Readonly<{
  value: DailyRewardConfig;
  disabled: boolean;
  onChange: (value: DailyRewardConfig) => void;
}>) {
  const updateTier = (index: number, patch: Partial<DailyRewardConfig["tiers"][number]>) =>
    onChange({
      ...value,
      tiers: value.tiers.map((tier, position) =>
        position === index ? { ...tier, ...patch } : tier,
      ),
    });
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        Khoảng trống giữa các bậc
        <select
          className={inputClass}
          disabled={disabled}
          value={value.gapPolicy}
          onChange={(event) =>
            onChange({
              ...value,
              gapPolicy: event.target.value as DailyRewardConfig["gapPolicy"],
            })
          }
        >
          <option value="REQUIRE_CONTIGUOUS">Không cho phép</option>
          <option value="ALLOW_GAPS">Cho phép</option>
        </select>
      </label>
      <div className="overflow-x-auto">
        <table className="attendance-table min-w-[1050px] text-left text-sm">
          <thead>
            <tr>
              <th>Mã</th>
              <th>Tên bậc</th>
              <th>Từ</th>
              <th>Tính cả mốc từ</th>
              <th>Đến (trống là không giới hạn)</th>
              <th>Tính cả mốc đến</th>
              <th>Thưởng (đ)</th>
              <th>Ưu tiên</th>
              {!disabled ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {value.tiers.map((tier, index) => (
              <tr key={`${tier.code}-${index}`}>
                <td>
                  <input
                    className={inputClass}
                    disabled={disabled}
                    value={tier.code}
                    onChange={(event) => updateTier(index, { code: event.target.value })}
                  />
                </td>
                <td>
                  <input
                    className={inputClass}
                    disabled={disabled}
                    value={tier.name}
                    onChange={(event) => updateTier(index, { name: event.target.value })}
                  />
                </td>
                <td>
                  <IntegerInput
                    className={inputClass}
                    disabled={disabled}
                    value={tier.minRevenue}
                    onValueChange={(next) => updateTier(index, { minRevenue: next })}
                  />
                </td>
                <td className="text-center">
                  <input
                    checked={tier.minInclusive}
                    disabled={disabled}
                    type="checkbox"
                    onChange={(event) => updateTier(index, { minInclusive: event.target.checked })}
                  />
                </td>
                <td>
                  <IntegerInput
                    className={inputClass}
                    disabled={disabled}
                    value={tier.maxRevenue ?? ""}
                    onValueChange={(next) => updateTier(index, { maxRevenue: next || null })}
                  />
                </td>
                <td className="text-center">
                  <input
                    checked={tier.maxInclusive}
                    disabled={disabled}
                    type="checkbox"
                    onChange={(event) => updateTier(index, { maxInclusive: event.target.checked })}
                  />
                </td>
                <td>
                  <IntegerInput
                    className={inputClass}
                    disabled={disabled}
                    value={tier.rewardAmount}
                    onValueChange={(next) => updateTier(index, { rewardAmount: next })}
                  />
                </td>
                <td>
                  <input
                    className={`${inputClass} w-20`}
                    disabled={disabled}
                    type="number"
                    value={tier.priority}
                    onChange={(event) =>
                      updateTier(index, { priority: Number(event.target.value) })
                    }
                  />
                </td>
                {!disabled ? (
                  <td>
                    <button
                      className="text-rose-700"
                      type="button"
                      onClick={() =>
                        onChange({
                          ...value,
                          tiers: value.tiers.filter((_, position) => position !== index),
                        })
                      }
                    >
                      Xóa
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            onChange({
              ...value,
              tiers: [
                ...value.tiers,
                {
                  code: `T${value.tiers.length + 1}`,
                  name: `Bậc ${value.tiers.length + 1}`,
                  minRevenue: "0",
                  maxRevenue: null,
                  minInclusive: true,
                  maxInclusive: false,
                  rewardAmount: "0",
                  priority: value.tiers.length,
                },
              ],
            })
          }
        >
          Thêm bậc
        </Button>
      ) : null}
    </div>
  );
}

const moneyColumns: ReadonlySet<string> = new Set([
  "minRevenue",
  "maxRevenue",
  "monthlyRevenueBonus",
  "attendanceBonus",
  "achievementBonus",
  "retainLevelBonus",
  "jumpLevelBonus",
]);

function MonthlyEditor({
  value,
  disabled,
  onChange,
}: Readonly<{
  value: MonthlyLevelConfig;
  disabled: boolean;
  onChange: (value: MonthlyLevelConfig) => void;
}>) {
  const updateLevel = (index: number, patch: Partial<MonthlyLevelConfig["levels"][number]>) =>
    onChange({
      ...value,
      levels: value.levels.map((level, position) =>
        position === index ? { ...level, ...patch } : level,
      ),
    });
  const textColumns: readonly Readonly<{
    key:
      | "code"
      | "name"
      | "minRevenue"
      | "maxRevenue"
      | "monthlyRevenueBonus"
      | "attendanceBonus"
      | "achievementBonus"
      | "retainLevelBonus"
      | "jumpLevelBonus"
      | "attendanceMinWorkUnits";
    label: string;
  }>[] = [
    { key: "code", label: "Mã" },
    { key: "name", label: "Tên" },
    { key: "minRevenue", label: "Mốc xu từ" },
    { key: "maxRevenue", label: "Mốc xu đến" },
    { key: "monthlyRevenueBonus", label: "Thưởng xu tháng (cũ)" },
    { key: "attendanceBonus", label: "Thưởng chuyên cần" },
    { key: "achievementBonus", label: "Thưởng thành tích" },
    { key: "retainLevelBonus", label: "Thưởng giữ bậc" },
    { key: "jumpLevelBonus", label: "Thưởng nhảy bậc" },
    { key: "attendanceMinWorkUnits", label: "Công tối thiểu" },
  ];
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        Khoảng trống giữa các bậc
        <select
          className={inputClass}
          disabled={disabled}
          value={value.gapPolicy}
          onChange={(event) =>
            onChange({
              ...value,
              gapPolicy: event.target.value as MonthlyLevelConfig["gapPolicy"],
            })
          }
        >
          <option value="REQUIRE_CONTIGUOUS">Không cho phép</option>
          <option value="ALLOW_GAPS">Cho phép</option>
        </select>
      </label>
      <div className="overflow-x-auto">
        <table className="attendance-table min-w-[2200px] text-left text-sm">
          <thead>
            <tr>
              {textColumns.map((column) => (
                <th key={column.key}>{column.label}</th>
              ))}
              <th>Thứ tự</th>
              <th>Tính cả mốc từ</th>
              <th>Tính cả mốc đến</th>
              <th>Live tối thiểu (phút)</th>
              <th>Bước nhảy</th>
              {!disabled ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {value.levels.map((level, index) => (
              <tr key={`${level.code}-${index}`}>
                {textColumns.map((column) => (
                  <td key={column.key}>
                    {moneyColumns.has(column.key) ? (
                      <IntegerInput
                        aria-label={`${column.label} bậc ${index + 1}`}
                        className={inputClass}
                        disabled={disabled}
                        onValueChange={(next) =>
                          updateLevel(index, {
                            [column.key]: column.key === "maxRevenue" && !next ? null : next,
                          })
                        }
                        value={level[column.key] ?? ""}
                      />
                    ) : (
                      <input
                        aria-label={`${column.label} bậc ${index + 1}`}
                        className={inputClass}
                        disabled={disabled}
                        onChange={(event) =>
                          updateLevel(index, {
                            [column.key]:
                              column.key === "attendanceMinWorkUnits" && !event.target.value
                                ? null
                                : event.target.value,
                          })
                        }
                        value={level[column.key] ?? ""}
                      />
                    )}
                  </td>
                ))}
                <td>
                  <input
                    className={`${inputClass} w-20`}
                    disabled={disabled}
                    type="number"
                    value={level.displayOrder}
                    onChange={(event) =>
                      updateLevel(index, { displayOrder: Number(event.target.value) })
                    }
                  />
                </td>
                <td className="text-center">
                  <input
                    checked={level.minInclusive}
                    disabled={disabled}
                    type="checkbox"
                    onChange={(event) => updateLevel(index, { minInclusive: event.target.checked })}
                  />
                </td>
                <td className="text-center">
                  <input
                    checked={level.maxInclusive}
                    disabled={disabled}
                    type="checkbox"
                    onChange={(event) => updateLevel(index, { maxInclusive: event.target.checked })}
                  />
                </td>
                <td>
                  <input
                    className={`${inputClass} w-28`}
                    disabled={disabled}
                    type="number"
                    value={level.achievementMinLiveMinutes ?? ""}
                    onChange={(event) =>
                      updateLevel(index, {
                        achievementMinLiveMinutes: event.target.value
                          ? Number(event.target.value)
                          : null,
                      })
                    }
                  />
                </td>
                <td>
                  <input
                    className={`${inputClass} w-20`}
                    disabled={disabled}
                    type="number"
                    value={level.jumpMinLevelSteps}
                    onChange={(event) =>
                      updateLevel(index, {
                        jumpMinLevelSteps: Number(event.target.value),
                      })
                    }
                  />
                </td>
                {!disabled ? (
                  <td>
                    <button
                      className="text-rose-700"
                      type="button"
                      onClick={() =>
                        onChange({
                          ...value,
                          levels: value.levels.filter((_, position) => position !== index),
                        })
                      }
                    >
                      Xóa
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!disabled ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            onChange({
              ...value,
              levels: [
                ...value.levels,
                {
                  code: `L${value.levels.length + 1}`,
                  name: `Bậc ${value.levels.length + 1}`,
                  displayOrder: value.levels.length + 1,
                  minRevenue: "0",
                  maxRevenue: null,
                  minInclusive: true,
                  maxInclusive: false,
                  monthlyRevenueBonus: "0",
                  attendanceBonus: "0",
                  achievementBonus: "0",
                  retainLevelBonus: "0",
                  jumpLevelBonus: "0",
                  attendanceMinWorkUnits: null,
                  achievementMinLiveMinutes: null,
                  jumpMinLevelSteps: 2,
                },
              ],
            })
          }
        >
          Thêm bậc
        </Button>
      ) : null}
    </div>
  );
}

function SalaryEditor({
  value,
  disabled,
  onChange,
}: Readonly<{
  value: SalaryConfig;
  disabled: boolean;
  onChange: (value: SalaryConfig) => void;
}>) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <label className="text-sm">
        Lương cơ bản (VND)
        <IntegerInput
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          value={value.baseSalary}
          onValueChange={(next) => onChange({ ...value, baseSalary: next })}
        />
      </label>
      <label className="text-sm">
        Ngày công chuẩn
        <input
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          value={value.standardWorkdays}
          onChange={(event) => onChange({ ...value, standardWorkdays: event.target.value })}
        />
      </label>
      <label className="text-sm">
        Tỷ lệ lương thử việc (%)
        <input
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          max={100}
          min={0}
          step="0.01"
          type="number"
          value={(value.probationSalaryRateBps ?? 8_500) / 100}
          onChange={(event) =>
            onChange({
              ...value,
              probationSalaryRateBps: Math.round(Number(event.target.value) * 100),
            })
          }
        />
      </label>
      <label className="text-sm">
        Số phút chuẩn mỗi ngày
        <input
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          type="number"
          value={value.standardDailyMinutes}
          onChange={(event) =>
            onChange({ ...value, standardDailyMinutes: Number(event.target.value) })
          }
        />
      </label>
      <label className="text-sm">
        Hệ số tăng ca (15000 là 1,5 lần)
        <input
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          type="number"
          value={value.overtime.multiplierBps}
          onChange={(event) =>
            onChange({
              ...value,
              overtime: { ...value.overtime, multiplierBps: Number(event.target.value) },
            })
          }
        />
      </label>
      <label className="text-sm">
        Tăng ca không tính mỗi ngày (phút)
        <input
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          type="number"
          value={value.overtime.eligibleAfterMinutes}
          onChange={(event) =>
            onChange({
              ...value,
              overtime: {
                ...value.overtime,
                eligibleAfterMinutes: Number(event.target.value),
              },
            })
          }
        />
      </label>
      <label className="text-sm">
        Cách tính theo công
        <select
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          value={value.attendancePolicy.prorateMode}
          onChange={(event) =>
            onChange({
              ...value,
              attendancePolicy: {
                ...value.attendancePolicy,
                prorateMode: event.target.value as SalaryConfig["attendancePolicy"]["prorateMode"],
              },
            })
          }
        >
          <option value="WORK_UNITS">Theo số công</option>
          <option value="PRESENT_DAYS">Theo ngày có mặt</option>
        </select>
      </label>
      <label className="text-sm">
        Công đủ lương (trống = không áp dụng)
        <input
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          value={value.attendancePolicy.minimumWorkUnitsForFullSalary ?? ""}
          onChange={(event) =>
            onChange({
              ...value,
              attendancePolicy: {
                ...value.attendancePolicy,
                minimumWorkUnitsForFullSalary: event.target.value || null,
              },
            })
          }
        />
      </label>
      <label className="text-sm">
        Đơn vị làm tròn
        <select
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          value={value.roundingPolicy.unit}
          onChange={(event) =>
            onChange({
              ...value,
              roundingPolicy: {
                ...value.roundingPolicy,
                unit: Number(event.target.value) as SalaryConfig["roundingPolicy"]["unit"],
              },
            })
          }
        >
          {[1, 10, 100, 1000].map((unit) => (
            <option key={unit} value={unit}>
              {unit.toLocaleString("vi-VN")} đ
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        Cách làm tròn
        <select
          className={`${inputClass} mt-1 w-full`}
          disabled={disabled}
          value={value.roundingPolicy.mode}
          onChange={(event) =>
            onChange({
              ...value,
              roundingPolicy: {
                ...value.roundingPolicy,
                mode: event.target.value as SalaryConfig["roundingPolicy"]["mode"],
              },
            })
          }
        >
          <option value="HALF_UP">Từ 0,5 làm tròn lên</option>
          <option value="HALF_EVEN">Làm tròn số chẵn gần nhất</option>
          <option value="FLOOR">Luôn làm tròn xuống</option>
          <option value="CEILING">Luôn làm tròn lên</option>
        </select>
      </label>
      <fieldset className="rounded-lg border border-slate-200 p-3 text-sm md:col-span-3">
        <legend>Trạng thái chấm công được tính</legend>
        <div className="flex flex-wrap gap-4">
          {(["DRAFT", "PRESENT", "ABSENT", "LEAVE"] as const).map((status) => (
            <label className="flex items-center gap-1" key={status}>
              <input
                checked={value.attendancePolicy.eligibleStatuses.includes(status)}
                disabled={disabled}
                type="checkbox"
                onChange={(event) =>
                  onChange({
                    ...value,
                    attendancePolicy: {
                      ...value.attendancePolicy,
                      eligibleStatuses: event.target.checked
                        ? [...value.attendancePolicy.eligibleStatuses, status]
                        : value.attendancePolicy.eligibleStatuses.filter(
                            (candidate) => candidate !== status,
                          ),
                    },
                  })
                }
              />
              {attendanceLabels[status]}
            </label>
          ))}
          <label className="flex items-center gap-1">
            <input
              checked={value.attendancePolicy.capAtStandardWorkdays}
              disabled={disabled}
              type="checkbox"
              onChange={(event) =>
                onChange({
                  ...value,
                  attendancePolicy: {
                    ...value.attendancePolicy,
                    capAtStandardWorkdays: event.target.checked,
                  },
                })
              }
            />
            Giới hạn ở công chuẩn
          </label>
          <label>
            Làm tròn tại{" "}
            <select
              className={inputClass}
              disabled={disabled}
              value={value.roundingPolicy.applyAt}
              onChange={(event) =>
                onChange({
                  ...value,
                  roundingPolicy: {
                    ...value.roundingPolicy,
                    applyAt: event.target.value as SalaryConfig["roundingPolicy"]["applyAt"],
                  },
                })
              }
            >
              <option value="COMPONENT">Từng thành phần</option>
              <option value="TOTAL">Tổng cuối</option>
            </select>
          </label>
        </div>
      </fieldset>
    </div>
  );
}

function KpiEditor({
  value,
  disabled,
  onChange,
}: Readonly<{
  value: KpiTemplateConfig;
  disabled: boolean;
  onChange: (value: KpiTemplateConfig) => void;
}>) {
  const update = (index: number, patch: Partial<KpiTemplateConfig["criteria"][number]>) =>
    onChange({
      ...value,
      criteria: value.criteria.map((criterion, position) =>
        position === index ? { ...criterion, ...patch } : criterion,
      ),
    });
  return (
    <div className="space-y-3 overflow-x-auto">
      <table className="attendance-table min-w-[1250px] text-left text-sm">
        <thead>
          <tr>
            <th>Mã</th>
            <th>Tiêu chí</th>
            <th>Mô tả</th>
            <th>Trọng số (10000 là 100%)</th>
            <th>Điểm tối đa</th>
            <th>Cần minh chứng</th>
            <th>Cần ghi chú</th>
            <th>Thứ tự</th>
            {!disabled ? <th /> : null}
          </tr>
        </thead>
        <tbody>
          {value.criteria.map((criterion, index) => (
            <tr key={`${criterion.code}-${index}`}>
              {(["code", "name", "description"] as const).map((key) => (
                <td key={key}>
                  <input
                    className={`${inputClass} w-44`}
                    disabled={disabled}
                    value={criterion[key]}
                    onChange={(event) => update(index, { [key]: event.target.value })}
                  />
                </td>
              ))}
              {(["weightBps", "maxScore"] as const).map((key) => (
                <td key={key}>
                  <input
                    className={`${inputClass} w-28`}
                    disabled={disabled}
                    type="number"
                    value={criterion[key]}
                    onChange={(event) => update(index, { [key]: Number(event.target.value) })}
                  />
                </td>
              ))}
              {(["requiredEvidence", "requiredNote"] as const).map((key) => (
                <td className="text-center" key={key}>
                  <input
                    checked={criterion[key]}
                    disabled={disabled}
                    type="checkbox"
                    onChange={(event) => update(index, { [key]: event.target.checked })}
                  />
                </td>
              ))}
              <td>
                <input
                  className={`${inputClass} w-20`}
                  disabled={disabled}
                  type="number"
                  value={criterion.displayOrder}
                  onChange={(event) => update(index, { displayOrder: Number(event.target.value) })}
                />
              </td>
              {!disabled ? (
                <td>
                  <button
                    className="text-rose-700"
                    type="button"
                    onClick={() =>
                      onChange({
                        ...value,
                        criteria: value.criteria.filter((_, position) => position !== index),
                      })
                    }
                  >
                    Xóa
                  </button>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      {!disabled ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            onChange({
              ...value,
              criteria: [
                ...value.criteria,
                {
                  code: `KPI_${value.criteria.length + 1}`,
                  name: `Tiêu chí ${value.criteria.length + 1}`,
                  description: "",
                  weightBps: 0,
                  maxScore: 100,
                  requiredEvidence: false,
                  requiredNote: false,
                  displayOrder: value.criteria.length,
                },
              ],
            })
          }
        >
          Thêm tiêu chí
        </Button>
      ) : null}
    </div>
  );
}

function ConfigEditor({
  value,
  disabled,
  onChange,
}: Readonly<{
  value: ConfiguredRule;
  disabled: boolean;
  onChange: (value: ConfiguredRule) => void;
}>) {
  if (value.kind === "DAILY_REWARD_TIERS") {
    return <DailyEditor disabled={disabled} value={value} onChange={onChange} />;
  }
  if (value.kind === "MONTHLY_LEVEL_RULES") {
    return <MonthlyEditor disabled={disabled} value={value} onChange={onChange} />;
  }
  if (value.kind === "SALARY_RULES") {
    return <SalaryEditor disabled={disabled} value={value} onChange={onChange} />;
  }
  return <KpiEditor disabled={disabled} value={value} onChange={onChange} />;
}

export function ConfiguredRuleCenter({
  isGeneralManager,
}: Readonly<{ isGeneralManager: boolean }>) {
  const [sets, setSets] = useState<readonly ConfiguredRuleSetDto[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [configuration, setConfiguration] = useState<ConfiguredRule | null>(null);
  const [notes, setNotes] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState(today());
  const [effectiveTo, setEffectiveTo] = useState("");
  const [month, setMonth] = useState(currentMonth());
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [impact, setImpact] = useState<RuleImpactPreviewDto | null>(null);
  const [comparison, setComparison] = useState<ConfiguredRuleComparisonDto | null>(null);
  const [proposals, setProposals] = useState<readonly LevelProposalDto[]>([]);
  const [levelOptions, setLevelOptions] = useState<readonly PerformanceLevelOptionDto[]>([]);
  const [overrides, setOverrides] = useState<Readonly<Record<string, string>>>({});
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<ConfiguredRuleType>("DAILY_REWARD_TIERS");
  const selectedVersionIdRef = useRef("");

  const versions = sets.flatMap((set) => set.versions);
  const selected = versions.find((version) => version.id === selectedVersionId);
  const selectedSet = sets.find((set) => set.id === selected?.ruleSetId);
  const editable = isGeneralManager && selected?.status === "DRAFT";

  const selectVersion = useCallback((next: ConfiguredRuleVersionDto | undefined) => {
    selectedVersionIdRef.current = next?.id ?? "";
    setSelectedVersionId(next?.id ?? "");
    setConfiguration(next ? structuredClone(next.configuration) : null);
    setNotes(next?.notes ?? "");
    setImpact(null);
    setComparison(null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const response = await fetch("/api/rules/configured", { cache: "no-store" });
    const payload = (await response.json()) as ApiPayload;
    if (!response.ok) {
      setMessage(payloadError(payload));
      setLoading(false);
      return;
    }
    const next = payload.data as readonly ConfiguredRuleSetDto[];
    setSets(next);
    selectVersion(
      next
        .flatMap((set) => set.versions)
        .find((version) => version.id === selectedVersionIdRef.current) ??
        next.flatMap((set) => set.versions)[0],
    );
    setLoading(false);
  }, [selectVersion]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  async function request(path: string, method: "POST" | "PATCH", body: unknown) {
    const response = await fetch(path, {
      method,
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as ApiPayload;
    if (!response.ok) throw new Error(payloadError(payload));
    return payload.data;
  }

  async function run(action: () => Promise<void>) {
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể xử lý yêu cầu.");
    }
  }

  async function reloadProposals() {
    const [proposalResponse, levelResponse] = await Promise.all([
      fetch(`/api/rules/configured/level-proposals?month=${encodeURIComponent(month)}`, {
        cache: "no-store",
      }),
      fetch("/api/rules/configured/levels", { cache: "no-store" }),
    ]);
    const [proposalPayload, levelPayload] = (await Promise.all([
      proposalResponse.json(),
      levelResponse.json(),
    ])) as [ApiPayload, ApiPayload];
    if (!proposalResponse.ok) throw new Error(payloadError(proposalPayload));
    if (!levelResponse.ok) throw new Error(payloadError(levelPayload));
    setProposals(proposalPayload.data as readonly LevelProposalDto[]);
    setLevelOptions(levelPayload.data as readonly PerformanceLevelOptionDto[]);
  }

  return (
    <section className="min-w-0">
      <PageToolbar
        actions={
          isGeneralManager ? null : (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[0.8125rem] font-semibold text-slate-600">
              Chỉ xem
            </span>
          )
        }
        title="Quy định nâng cao"
      />
      <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">
        Quy định đã áp dụng không sửa trực tiếp. Muốn thay đổi, hãy tạo bản nháp, sửa rồi áp dụng.
      </p>

      {message ? (
        <p className="mt-4 rounded-lg bg-slate-100 p-3 text-sm" role="status">
          {message}
        </p>
      ) : null}

      <div className="mt-5 grid gap-3 md:grid-cols-[1fr_2fr]">
        <label className="text-sm">
          Phiên bản
          <select
            className={`${inputClass} mt-1 w-full`}
            disabled={loading}
            value={selectedVersionId}
            onChange={(event) =>
              selectVersion(versions.find((version) => version.id === event.target.value))
            }
          >
            {sets.flatMap((set) =>
              set.versions.map((version) => (
                <option key={version.id} value={version.id}>
                  {typeLabels[set.type]}: {set.name}, bản {version.versionNo} (
                  {statusLabels[version.effectiveStatus].toLowerCase()})
                </option>
              )),
            )}
          </select>
        </label>
        <label className="text-sm">
          Ghi chú phiên bản
          <input
            className={`${inputClass} mt-1 w-full`}
            disabled={!editable}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
      </div>

      {configuration && selected ? (
        <div className="mt-5 border-t-2 border-brand-700 pt-4">
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <strong className="text-slate-900">{selectedSet?.name}</strong>
            <span>bản {selected.versionNo}</span>
            <span className="rounded-full bg-brand-100 px-3 py-1 text-[0.8125rem] font-semibold text-brand-800">
              {statusLabels[selected.effectiveStatus]}
            </span>
            <span>
              {selected.effectiveFrom
                ? `từ ${displayDate(selected.effectiveFrom)}${
                    selected.effectiveTo ? ` đến trước ${displayDate(selected.effectiveTo)}` : ""
                  }`
                : "chưa áp dụng"}
            </span>
          </div>
          <ConfigEditor disabled={!editable} value={configuration} onChange={setConfiguration} />
        </div>
      ) : (
        <p className="mt-5 text-sm text-slate-500">
          {loading ? "Đang tải quy định…" : "Chưa có quy định."}
        </p>
      )}

      {isGeneralManager && selected ? (
        <>
          <div className="mt-4 grid gap-3 md:grid-cols-4">
            <label className="text-sm">
              Áp dụng từ ngày
              <input
                className={`${inputClass} mt-1 w-full`}
                type="date"
                value={effectiveFrom}
                onChange={(event) => setEffectiveFrom(event.target.value)}
              />
            </label>
            <label className="text-sm">
              Đến trước ngày (trống là không giới hạn)
              <input
                className={`${inputClass} mt-1 w-full`}
                type="date"
                value={effectiveTo}
                onChange={(event) => setEffectiveTo(event.target.value)}
              />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {editable && configuration ? (
              <>
                <Button
                  type="button"
                  onClick={() =>
                    void run(async () => {
                      const updated = (await request(
                        `/api/rules/configured/versions/${selected.id}`,
                        "PATCH",
                        {
                          configuration,
                          notes: notes || null,
                          rowVersion: selected.rowVersion,
                        },
                      )) as ConfiguredRuleVersionDto;
                      setMessage("Đã lưu bản nháp.");
                      await load();
                      selectVersion(updated);
                    })
                  }
                >
                  Lưu bản nháp
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    void run(async () => {
                      await request(
                        `/api/rules/configured/versions/${selected.id}/publish`,
                        "POST",
                        {
                          effectiveFrom,
                          effectiveTo: effectiveTo || null,
                          rowVersion: selected.rowVersion,
                        },
                      );
                      setMessage("Đã áp dụng phiên bản này.");
                      await load();
                    })
                  }
                >
                  Áp dụng
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                void run(async () => {
                  const draft = (await request("/api/rules/configured/drafts", "POST", {
                    ruleSetId: selected.ruleSetId,
                    cloneFromVersionId: selected.id,
                    notes: selected.notes,
                  })) as ConfiguredRuleVersionDto;
                  setMessage("Đã tạo bản nháp mới.");
                  await load();
                  selectVersion(draft);
                })
              }
            >
              Tạo bản nháp từ bản này
            </Button>
            {selected.status === "ACTIVE" || selected.status === "SCHEDULED" ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void run(async () => {
                    await request(`/api/rules/configured/versions/${selected.id}/retire`, "POST", {
                      effectiveTo: effectiveTo,
                      rowVersion: selected.rowVersion,
                    });
                    setMessage("Đã ngừng áp dụng phiên bản.");
                    await load();
                  })
                }
              >
                Ngừng áp dụng
              </Button>
            ) : null}
          </div>
        </>
      ) : null}

      {isGeneralManager && selected?.status === "DRAFT" ? (
        <div className="mt-8 border-t-2 border-brand-700 pt-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">
              Thử với số liệu tháng
              <input
                className={`${inputClass} mt-1 block`}
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
              />
            </label>
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                void run(async () => {
                  setImpact(
                    (await request("/api/rules/configured/impact-preview", "POST", {
                      ruleVersionId: selected.id,
                      month,
                    })) as RuleImpactPreviewDto,
                  );
                })
              }
            >
              Xem thay đổi
            </Button>
            {selectedSet && selectedSet.versions.length > 1 ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void run(async () => {
                    const previous = selectedSet.versions.find(
                      (version) => version.id !== selected.id,
                    );
                    if (!previous) return;
                    const response = await fetch(
                      `/api/rules/configured/compare?fromVersionId=${previous.id}&toVersionId=${selected.id}`,
                      { cache: "no-store" },
                    );
                    const payload = (await response.json()) as ApiPayload;
                    if (!response.ok) throw new Error(payloadError(payload));
                    setComparison(payload.data as ConfiguredRuleComparisonDto);
                  })
                }
              >
                So với bản trước
              </Button>
            ) : null}
          </div>
          {impact ? (
            <div className="mt-4 overflow-x-auto">
              <p className="text-sm font-medium">
                Tổng hiện tại {numberText(impact.totals.baselineValue)}, bản nháp{" "}
                {numberText(impact.totals.draftValue)}, chênh lệch {numberText(impact.totals.delta)}
              </p>
              <table className="attendance-table attendance-table-roomy mt-2 min-w-[40rem] text-left text-sm">
                <thead>
                  <tr>
                    <th>Nhân viên</th>
                    <th>Hiện hành</th>
                    <th>Bản nháp</th>
                    <th>Chênh lệch</th>
                  </tr>
                </thead>
                <tbody>
                  {impact.rows.map((row) => (
                    <tr key={row.staffId}>
                      <td>
                        {row.staffCode} — {row.fullName}
                      </td>
                      <td>{numberText(row.baselineValue)}</td>
                      <td>{numberText(row.draftValue)}</td>
                      <td>{numberText(row.delta)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {comparison ? (
            <p className="mt-3 text-sm">
              Trường thay đổi: {comparison.changedPaths.join(", ") || "Không đổi"}
            </p>
          ) : null}
        </div>
      ) : null}

      {isGeneralManager ? (
        <div className="mt-8 border-t-2 border-brand-700 pt-4">
          <h3 className="text-lg font-semibold">Đề xuất cấp bậc tháng</h3>
          <p className="mt-1 text-sm text-slate-600">
            Cấp bậc đã xác nhận được áp dụng từ ngày đầu tháng sau.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <input
              className={inputClass}
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                void run(async () => {
                  await request("/api/rules/configured/level-proposals/generate", "POST", {
                    month,
                  });
                  await reloadProposals();
                  setMessage("Đã tạo đề xuất cấp bậc.");
                })
              }
            >
              Tạo đề xuất
            </Button>
            <Button type="button" variant="secondary" onClick={() => void run(reloadProposals)}>
              Tải danh sách
            </Button>
          </div>
          {proposals.length > 0 ? (
            <div className="mt-3 overflow-x-auto">
              <table className="attendance-table min-w-[900px] text-left text-sm">
                <thead>
                  <tr>
                    <th>Nhân viên</th>
                    <th>Tổng xu</th>
                    <th>Đề xuất</th>
                    <th>Áp dụng từ</th>
                    <th>Trạng thái</th>
                    <th>Chọn bậc khác (không bắt buộc)</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {proposals.map((proposal) => (
                    <tr key={proposal.id}>
                      <td>
                        {proposal.staff.staffCode} — {proposal.staff.fullName}
                      </td>
                      <td>{numberText(proposal.monthlyRevenue)}</td>
                      <td>
                        {proposal.suggestedLevel.code} — {proposal.suggestedLevel.name}
                      </td>
                      <td>{displayDate(proposal.effectiveFrom)}</td>
                      <td>{proposalLabels[proposal.status]}</td>
                      <td>
                        <select
                          className={`${inputClass} w-full`}
                          disabled={proposal.status !== "PENDING"}
                          value={overrides[proposal.id] ?? ""}
                          onChange={(event) =>
                            setOverrides({ ...overrides, [proposal.id]: event.target.value })
                          }
                        >
                          <option value="">Theo đề xuất</option>
                          {levelOptions.map((level) => (
                            <option key={level.id} value={level.id}>
                              {level.code} — {level.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {proposal.status === "PENDING" ? (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              void run(async () => {
                                await request(
                                  `/api/rules/configured/level-proposals/${proposal.id}/confirm`,
                                  "POST",
                                  {
                                    version: proposal.version,
                                    performanceLevelId: overrides[proposal.id] || null,
                                  },
                                );
                                await reloadProposals();
                              })
                            }
                          >
                            Xác nhận
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
      {isGeneralManager ? (
        <details className="mt-8 border-t border-slate-200 pt-3">
          <summary className="cursor-pointer py-1 font-semibold">Tạo bộ quy định mới</summary>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm">
              Loại quy định
              <select
                className={`${inputClass} mt-1 block`}
                value={newType}
                onChange={(event) => setNewType(event.target.value as ConfiguredRuleType)}
              >
                {Object.entries(typeLabels).map(([type, label]) => (
                  <option key={type} value={type}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-64 flex-1 text-sm">
              Tên bộ quy định mới
              <input
                className={`${inputClass} mt-1 w-full`}
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
              />
            </label>
            <Button
              disabled={!newName.trim()}
              type="button"
              variant="secondary"
              onClick={() =>
                void run(async () => {
                  const created = (await request("/api/rules/configured", "POST", {
                    type: newType,
                    name: newName,
                  })) as ConfiguredRuleSetDto;
                  setNewName("");
                  setMessage("Đã tạo bộ quy định và bản nháp đầu tiên.");
                  await load();
                  selectVersion(created.versions[0]);
                })
              }
            >
              Tạo bộ quy định
            </Button>
          </div>
        </details>
      ) : null}
    </section>
  );
}
