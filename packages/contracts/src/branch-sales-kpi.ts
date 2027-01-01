import { z } from "zod";

const idSchema = z.uuid();
const businessMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Tháng phải có định dạng YYYY-MM.");
const reasonSchema = z.string().trim().min(1, "Lý do là bắt buộc.").max(500);
const notesSchema = z.string().trim().max(2_000).nullable();
function isPostgresBigInt(value: string): boolean {
  try {
    return /^\d+$/.test(value) && BigInt(value) <= 9_223_372_036_854_775_807n;
  } catch {
    return false;
  }
}
const amountSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, "Giá trị phải là số nguyên không âm.")
  .refine(isPostgresBigInt, "Giá trị vượt giới hạn lưu trữ.");
const positiveAmountSchema = amountSchema.refine(
  (value) => isPostgresBigInt(value) && BigInt(value) > 0n,
  "Giá trị phải lớn hơn 0.",
);

export const BRANCH_SALES_KPI_GRADE_CODES = ["D", "C", "B-", "B", "B+", "A-", "A", "A+"] as const;

export const branchSalesKpiGrowthBandSchema = z
  .object({
    code: z.string().trim().min(1).max(40),
    minCompletionBps: z.number().int().min(0).max(10_000_000),
    behavior: z.enum(["KEEP_PREVIOUS_TARGET", "ACTUAL_PLUS_PREVIOUS_TARGET_RATE"]),
    increaseBps: z.number().int().min(0).max(1_000_000),
  })
  .strict();

export const branchSalesKpiGradeBandSchema = z
  .object({
    code: z.enum(BRANCH_SALES_KPI_GRADE_CODES),
    name: z.string().trim().min(1).max(80),
    minCompletionBps: z.number().int().min(0).max(10_000_000),
    displayOrder: z.number().int().min(0).max(100),
  })
  .strict();

export const branchSalesKpiPolicyConfigSchema = z
  .object({
    kind: z.literal("BRANCH_SALES_KPI_POLICY"),
    roundingMode: z.literal("CEILING"),
    roundingUnit: z.literal(1),
    growthBands: z.array(branchSalesKpiGrowthBandSchema).min(1).max(50),
    gradeBands: z.array(branchSalesKpiGradeBandSchema).min(1).max(50),
  })
  .strict()
  .superRefine((configuration, context) => {
    const growthCodes = new Set<string>();
    let previousGrowthThreshold: number | null = null;
    configuration.growthBands.forEach((band, index) => {
      if (growthCodes.has(band.code)) {
        context.addIssue({
          code: "custom",
          message: "Mã mức tăng không được trùng.",
          path: ["growthBands", index, "code"],
        });
      }
      growthCodes.add(band.code);
      if (previousGrowthThreshold !== null && band.minCompletionBps <= previousGrowthThreshold) {
        context.addIssue({
          code: "custom",
          message: "Mốc hoàn thành của mức tăng phải tăng dần.",
          path: ["growthBands", index, "minCompletionBps"],
        });
      }
      previousGrowthThreshold = band.minCompletionBps;
      if (index === 0 && band.minCompletionBps !== 0) {
        context.addIssue({
          code: "custom",
          message: "Mức tăng đầu tiên phải bắt đầu từ 0%.",
          path: ["growthBands", index, "minCompletionBps"],
        });
      }
      if (band.behavior === "KEEP_PREVIOUS_TARGET" && band.increaseBps !== 0) {
        context.addIssue({
          code: "custom",
          message: "Mức giữ nguyên KPI phải có tỷ lệ tăng bằng 0.",
          path: ["growthBands", index, "increaseBps"],
        });
      }
      if (
        band.minCompletionBps < 10_000 &&
        (band.behavior !== "KEEP_PREVIOUS_TARGET" || band.increaseBps !== 0)
      ) {
        context.addIssue({
          code: "custom",
          message: "Mọi tỷ lệ dưới 100% phải giữ nguyên KPI kỳ trước.",
          path: ["growthBands", index, "behavior"],
        });
      }
      if (band.minCompletionBps >= 10_000 && band.behavior !== "ACTUAL_PLUS_PREVIOUS_TARGET_RATE") {
        context.addIssue({
          code: "custom",
          message: "Từ 100% trở lên phải dùng công thức actual cộng tỷ lệ KPI kỳ trước.",
          path: ["growthBands", index, "behavior"],
        });
      }
    });
    if (!configuration.growthBands.some((band) => band.minCompletionBps === 10_000)) {
      context.addIssue({
        code: "custom",
        message: "Cấu hình tăng KPI phải có ranh giới chính xác tại 100%.",
        path: ["growthBands"],
      });
    }

    const gradeCodes = new Set<string>();
    const gradeOrders = new Set<number>();
    let previousGradeThreshold: number | null = null;
    configuration.gradeBands.forEach((band, index) => {
      const expectedCode = BRANCH_SALES_KPI_GRADE_CODES[index];
      if (band.code !== expectedCode) {
        context.addIssue({
          code: "custom",
          message: "Thang xếp loại phải theo đúng thứ tự D, C, B-, B, B+, A-, A, A+.",
          path: ["gradeBands", index, "code"],
        });
      }
      if (gradeCodes.has(band.code)) {
        context.addIssue({
          code: "custom",
          message: "Mã xếp loại không được trùng.",
          path: ["gradeBands", index, "code"],
        });
      }
      gradeCodes.add(band.code);
      if (gradeOrders.has(band.displayOrder)) {
        context.addIssue({
          code: "custom",
          message: "Thứ tự xếp loại không được trùng.",
          path: ["gradeBands", index, "displayOrder"],
        });
      }
      gradeOrders.add(band.displayOrder);
      if (band.displayOrder !== index) {
        context.addIssue({
          code: "custom",
          message: "Thứ tự hiển thị phải khớp vị trí chuẩn của xếp loại.",
          path: ["gradeBands", index, "displayOrder"],
        });
      }
      if (previousGradeThreshold !== null && band.minCompletionBps <= previousGradeThreshold) {
        context.addIssue({
          code: "custom",
          message: "Mốc xếp loại phải tăng dần.",
          path: ["gradeBands", index, "minCompletionBps"],
        });
      }
      previousGradeThreshold = band.minCompletionBps;
      if (index === 0 && band.minCompletionBps !== 0) {
        context.addIssue({
          code: "custom",
          message: "Xếp loại đầu tiên phải bắt đầu từ 0%.",
          path: ["gradeBands", index, "minCompletionBps"],
        });
      }
    });
    for (const code of BRANCH_SALES_KPI_GRADE_CODES) {
      if (!gradeCodes.has(code)) {
        context.addIssue({
          code: "custom",
          message: `Thiếu xếp loại ${code}.`,
          path: ["gradeBands"],
        });
      }
    }
  });

export const branchSalesKpiPolicyDraftCreateSchema = z.object({
  cloneFromVersionId: idSchema.nullable().optional(),
  notes: notesSchema.optional(),
  reason: reasonSchema,
});

export const branchSalesKpiPolicyDraftUpdateSchema = z.object({
  configuration: branchSalesKpiPolicyConfigSchema,
  notes: notesSchema,
  rowVersion: z.number().int().positive(),
  reason: reasonSchema,
});

export const branchSalesKpiPolicyPublishSchema = z
  .object({
    effectiveFrom: z.iso.date(),
    effectiveTo: z.iso.date().nullable(),
    rowVersion: z.number().int().positive(),
    reason: reasonSchema,
  })
  .refine(({ effectiveFrom, effectiveTo }) => !effectiveTo || effectiveFrom < effectiveTo, {
    message: "Ngày kết thúc phải sau ngày bắt đầu.",
    path: ["effectiveTo"],
  });

export const branchSalesKpiPolicyRetireSchema = z.object({
  effectiveTo: z.iso.date(),
  rowVersion: z.number().int().positive(),
  reason: reasonSchema,
});

export const branchSalesKpiPlanListQuerySchema = z.object({
  month: businessMonthSchema.optional(),
});

export const branchSalesKpiPlanCreateSchema = z.object({
  month: businessMonthSchema,
  reason: reasonSchema,
});

export const branchSalesKpiTargetDraftSchema = z
  .object({
    branchId: idSchema,
    responsibleManagerStaffId: idSchema.nullable(),
    baselinePreviousTargetAmount: positiveAmountSchema.nullable(),
    baselinePreviousActualAmount: amountSchema.nullable(),
    baselineReason: z.string().trim().max(500).nullable(),
    directorOverrideAmount: positiveAmountSchema.nullable(),
    directorOverrideReason: z.string().trim().max(500).nullable(),
  })
  .superRefine((target, context) => {
    const hasBaseline =
      target.baselinePreviousTargetAmount !== null || target.baselinePreviousActualAmount !== null;
    if (
      hasBaseline &&
      (target.baselinePreviousTargetAmount === null ||
        target.baselinePreviousActualAmount === null ||
        !target.baselineReason)
    ) {
      context.addIssue({
        code: "custom",
        message: "Baseline cần đủ KPI, doanh số và lý do.",
        path: ["baselineReason"],
      });
    }
    if (!hasBaseline && target.baselineReason) {
      context.addIssue({
        code: "custom",
        message: "Không nhập lý do nếu không có baseline.",
        path: ["baselineReason"],
      });
    }
    if (target.directorOverrideAmount !== null && !target.directorOverrideReason) {
      context.addIssue({
        code: "custom",
        message: "Điều chỉnh KPI phải có lý do.",
        path: ["directorOverrideReason"],
      });
    }
    if (target.directorOverrideAmount === null && target.directorOverrideReason) {
      context.addIssue({
        code: "custom",
        message: "Không nhập lý do nếu không điều chỉnh KPI.",
        path: ["directorOverrideReason"],
      });
    }
  });

export const branchSalesKpiPlanUpdateSchema = z.object({
  version: z.number().int().positive(),
  companyTargetAmount: positiveAmountSchema.nullable(),
  targets: z.array(branchSalesKpiTargetDraftSchema).min(1).max(500),
  reason: reasonSchema,
});

export const branchSalesKpiPlanPublishSchema = z.object({
  version: z.number().int().positive(),
  reason: reasonSchema,
});

export const branchSalesKpiActualOverrideSchema = z
  .object({
    branchId: idSchema,
    amount: amountSchema.nullable(),
    reason: z.string().trim().max(500).nullable(),
  })
  .superRefine((override, context) => {
    if (override.amount !== null && !override.reason) {
      context.addIssue({
        code: "custom",
        message: "Điều chỉnh doanh số phải có lý do.",
        path: ["reason"],
      });
    }
    if (override.amount === null && override.reason) {
      context.addIssue({
        code: "custom",
        message: "Không nhập lý do nếu không điều chỉnh doanh số.",
        path: ["reason"],
      });
    }
  });

export const branchSalesKpiPlanCloseSchema = z.object({
  version: z.number().int().positive(),
  actualOverrides: z.array(branchSalesKpiActualOverrideSchema).max(500).default([]),
  reason: reasonSchema,
});

export const branchSalesKpiResultCorrectionSchema = z.object({
  targetId: idSchema,
  previousResultId: idSchema,
  previousResultVersion: z.number().int().positive(),
  finalActualAmount: amountSchema,
  reason: reasonSchema,
});

export const branchSalesKpiAssignmentQuerySchema = z.object({
  month: businessMonthSchema,
  branchId: idSchema.optional(),
});

export const branchSalesKpiReportQuerySchema = z.object({
  month: businessMonthSchema,
  branchId: idSchema.optional(),
});

export type BranchSalesKpiPolicyConfig = z.infer<typeof branchSalesKpiPolicyConfigSchema>;
export type BranchSalesKpiPolicyDraftCreateInput = z.infer<
  typeof branchSalesKpiPolicyDraftCreateSchema
>;
export type BranchSalesKpiPolicyDraftUpdateInput = z.infer<
  typeof branchSalesKpiPolicyDraftUpdateSchema
>;
export type BranchSalesKpiPolicyPublishInput = z.infer<typeof branchSalesKpiPolicyPublishSchema>;
export type BranchSalesKpiPolicyRetireInput = z.infer<typeof branchSalesKpiPolicyRetireSchema>;
export type BranchSalesKpiPlanListQuery = z.infer<typeof branchSalesKpiPlanListQuerySchema>;
export type BranchSalesKpiPlanCreateInput = z.infer<typeof branchSalesKpiPlanCreateSchema>;
export type BranchSalesKpiPlanUpdateInput = z.infer<typeof branchSalesKpiPlanUpdateSchema>;
export type BranchSalesKpiPlanPublishInput = z.infer<typeof branchSalesKpiPlanPublishSchema>;
export type BranchSalesKpiPlanCloseInput = z.infer<typeof branchSalesKpiPlanCloseSchema>;
export type BranchSalesKpiResultCorrectionInput = z.infer<
  typeof branchSalesKpiResultCorrectionSchema
>;
export type BranchSalesKpiAssignmentQuery = z.infer<typeof branchSalesKpiAssignmentQuerySchema>;
export type BranchSalesKpiReportQuery = z.infer<typeof branchSalesKpiReportQuerySchema>;

export type BranchSalesKpiPolicyVersionDto = Readonly<{
  id: string;
  versionNo: number;
  status: "DRAFT" | "SCHEDULED" | "ACTIVE" | "RETIRED";
  effectiveFrom: string | null;
  effectiveTo: string | null;
  notes: string | null;
  rowVersion: number;
  configuration: BranchSalesKpiPolicyConfig;
  createdAt: string;
  publishedAt: string | null;
}>;

export type BranchSalesKpiPolicyDto = Readonly<{
  ruleSetId: string | null;
  ruleSetName: string;
  versions: readonly BranchSalesKpiPolicyVersionDto[];
}>;

export type BranchSalesKpiBranchDto = Readonly<{
  id: string;
  code: string;
  name: string;
}>;

export type BranchSalesKpiManagerDto = Readonly<{
  id: string;
  staffCode: string;
  fullName: string;
}>;

export type BranchSalesKpiTargetDto = Readonly<{
  id: string;
  branch: BranchSalesKpiBranchDto;
  responsibleManager: BranchSalesKpiManagerDto | null;
  managerCandidates: readonly BranchSalesKpiManagerDto[];
  sourceType: "PREVIOUS_RESULT" | "MANUAL_BASELINE" | "MANUAL_TARGET" | null;
  previousTargetAmount: string | null;
  previousActualAmount: string | null;
  baselineReason: string | null;
  completionBps: string | null;
  growthBandCode: string | null;
  growthRateBps: number | null;
  formulaTargetAmount: string | null;
  directorOverrideAmount: string | null;
  directorOverrideReason: string | null;
  finalTargetAmount: string | null;
  status: "MISSING_BASELINE" | "READY" | "OVERRIDDEN";
}>;

export type BranchSalesKpiPlanDto = Readonly<{
  id: string;
  month: string;
  revision: number;
  status: "DRAFT" | "PUBLISHED" | "SUPERSEDED";
  version: number;
  companyTargetAmount: string | null;
  totalFinalTargetAmount: string | null;
  allocationDifferenceAmount: string | null;
  allocationStatus: "BELOW" | "EQUAL" | "ABOVE" | "INCOMPLETE";
  revenueUnit: "VND" | "THOUSAND_VND" | "COIN";
  revenueScale: number;
  currentRevenueUnit: "VND" | "THOUSAND_VND" | "COIN";
  currentRevenueScale: number;
  ruleVersion: Readonly<{ id: string; versionNo: number }>;
  targets: readonly BranchSalesKpiTargetDto[];
  publishedAt: string | null;
  resultsClosed: boolean;
}>;

export type BranchSalesKpiGradeThresholdDto = Readonly<{
  code: (typeof BRANCH_SALES_KPI_GRADE_CODES)[number];
  name: string;
  minCompletionBps: number;
  minimumAmount: string;
}>;

export type BranchSalesKpiAssignmentRowDto = Readonly<{
  targetId: string;
  branch: BranchSalesKpiBranchDto;
  responsibleManager: BranchSalesKpiManagerDto | null;
  finalTargetAmount: string;
  gradeThresholds: readonly BranchSalesKpiGradeThresholdDto[];
}>;

export type BranchSalesKpiAssignmentDto = Readonly<{
  month: string;
  status: "NOT_PUBLISHED" | "PUBLISHED";
  revenueUnit: "VND" | "THOUSAND_VND" | "COIN";
  revenueScale: number;
  rows: readonly BranchSalesKpiAssignmentRowDto[];
}>;

export type BranchSalesKpiReportRowDto = Readonly<{
  targetId: string;
  branch: BranchSalesKpiBranchDto;
  responsibleManager: BranchSalesKpiManagerDto | null;
  finalTargetAmount: string;
  finalActualAmount: string | null;
  resultRevision: number | null;
  resultVersion: number | null;
  completionBps: string | null;
  gradeCode: (typeof BRANCH_SALES_KPI_GRADE_CODES)[number] | null;
  varianceAmount: string | null;
  status: "WAITING_RESULT" | "CLOSED";
}>;

export type BranchSalesKpiInternalReportRowDto = BranchSalesKpiReportRowDto &
  Readonly<{
    resultId: string | null;
    formulaTargetAmount: string | null;
    adjustmentBps: string | null;
    directorOverrideAmount: string | null;
    directorOverrideReason: string | null;
    sourceActualAmount: string | null;
    actualOverrideAmount: string | null;
    actualOverrideReason: string | null;
    closeReason: string | null;
    correctionReason: string | null;
  }>;

export type BranchSalesKpiYearSummaryDto = Readonly<{
  month: string;
  revenueUnit: "VND" | "THOUSAND_VND" | "COIN" | null;
  revenueScale: number | null;
  totalTargetAmount: string | null;
  totalActualAmount: string | null;
  completionBps: string | null;
  completeBranchCount: number;
  totalBranchCount: number;
}>;

type BranchSalesKpiReportBaseDto = Readonly<{
  month: string;
  revenueUnit: "VND" | "THOUSAND_VND" | "COIN";
  revenueScale: number;
  totals: Readonly<{
    targetAmount: string | null;
    actualAmount: string | null;
    completionBps: string | null;
    completeBranchCount: number;
    totalBranchCount: number;
  }>;
  yearSummary: readonly BranchSalesKpiYearSummaryDto[];
}>;

export type BranchSalesKpiInternalReportDto = BranchSalesKpiReportBaseDto &
  Readonly<{
    scope: "INTERNAL";
    planId: string | null;
    companyTargetAmount: string | null;
    allocationDifferenceAmount: string | null;
    rows: readonly BranchSalesKpiInternalReportRowDto[];
  }>;

export type BranchSalesKpiManagerReportDto = BranchSalesKpiReportBaseDto &
  Readonly<{
    scope: "BRANCH";
    rows: readonly BranchSalesKpiReportRowDto[];
  }>;

export type BranchSalesKpiReportDto =
  | BranchSalesKpiInternalReportDto
  | BranchSalesKpiManagerReportDto;
