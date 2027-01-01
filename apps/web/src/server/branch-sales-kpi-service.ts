import {
  BRANCH_SALES_KPI_GRADE_CODES,
  branchSalesKpiPolicyConfigSchema,
  type BranchSalesKpiAssignmentDto,
  type BranchSalesKpiAssignmentQuery,
  type BranchSalesKpiManagerDto,
  type BranchSalesKpiPlanCreateInput,
  type BranchSalesKpiPlanDto,
  type BranchSalesKpiPlanListQuery,
  type BranchSalesKpiPlanCloseInput,
  type BranchSalesKpiPlanPublishInput,
  type BranchSalesKpiPlanUpdateInput,
  type BranchSalesKpiPolicyConfig,
  type BranchSalesKpiPolicyDraftCreateInput,
  type BranchSalesKpiPolicyDraftUpdateInput,
  type BranchSalesKpiPolicyDto,
  type BranchSalesKpiPolicyPublishInput,
  type BranchSalesKpiPolicyRetireInput,
  type BranchSalesKpiPolicyVersionDto,
  type BranchSalesKpiReportDto,
  type BranchSalesKpiReportQuery,
  type BranchSalesKpiResultCorrectionInput,
} from "@ald/contracts";
import { prisma, Prisma, type BranchSalesKpiTarget, type RuleVersionStatus } from "@ald/db";
import {
  BranchSalesKpiValidationError,
  buildBranchSalesKpiGradeThresholds,
  calculateBranchSalesKpiTarget,
  calculateCompletionBasisPoints,
  classifyBranchSalesKpiGrade,
  DEFAULT_BRANCH_SALES_KPI_POLICY,
  DomainError,
  enumerateBusinessMonth,
  requirePermission,
  toBusinessDateString,
  validateBranchSalesKpiPolicy,
  type ActorContext,
} from "@ald/domain";

import { parseBusinessDate } from "./business-date";
import type { RequestMetadata } from "./request-metadata";

type Transaction = Prisma.TransactionClient;

const POLICY_NAME = "KPI doanh số cơ sở";
const POLICY_TYPE = "BRANCH_SALES_KPI_POLICY" as const;

const policyVersionSelect = {
  id: true,
  ruleSetId: true,
  versionNo: true,
  status: true,
  effectiveFrom: true,
  effectiveTo: true,
  notes: true,
  configuration: true,
  rowVersion: true,
  createdAt: true,
  publishedAt: true,
} satisfies Prisma.RuleVersionSelect;

const planInclude = {
  company: {
    select: { revenueUnit: true, revenueScale: true },
  },
  ruleVersion: {
    select: { id: true, versionNo: true, configuration: true },
  },
  targets: {
    include: {
      branch: { select: { id: true, code: true, name: true } },
      responsibleManager: { select: { id: true, staffCode: true, fullName: true } },
      results: {
        where: { status: "CLOSED" as const },
        select: { id: true },
        take: 1,
      },
    },
    orderBy: { branch: { code: "asc" as const } },
  },
} satisfies Prisma.BranchSalesKpiPlanInclude;

const reportPlanInclude = {
  ruleVersion: {
    select: { id: true, versionNo: true, configuration: true },
  },
  targets: {
    include: {
      branch: { select: { id: true, code: true, name: true } },
      responsibleManager: { select: { id: true, staffCode: true, fullName: true } },
      results: {
        where: { status: "CLOSED" as const },
        orderBy: { revision: "desc" as const },
        take: 1,
      },
    },
    orderBy: { branch: { code: "asc" as const } },
  },
} satisfies Prisma.BranchSalesKpiPlanInclude;

type PolicyVersionRecord = Prisma.RuleVersionGetPayload<{
  select: typeof policyVersionSelect;
}>;
type PlanRecord = Prisma.BranchSalesKpiPlanGetPayload<{ include: typeof planInclude }>;
type ReportPlanRecord = Prisma.BranchSalesKpiPlanGetPayload<{
  include: typeof reportPlanInclude;
}>;

function requireGeneralManager(
  actor: ActorContext,
  action: Parameters<typeof requirePermission>[1],
) {
  requirePermission(actor, action);
  if (actor.role !== "GENERAL_MANAGER") {
    throw new DomainError("FORBIDDEN", "Chỉ Tổng quản lý được thực hiện thao tác này.");
  }
}

function auditJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function isRuleVersionConstraintConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (("code" in error && (error.code === "P2002" || error.code === "P2004")) ||
      ("message" in error &&
        typeof error.message === "string" &&
        error.message.includes("rule_versions_no_published_overlap")))
  );
}

async function appendAudit(
  tx: Transaction,
  actor: ActorContext,
  metadata: RequestMetadata,
  input: Readonly<{
    action: string;
    entityType: string;
    entityId: string;
    reason: string;
    before?: unknown;
    after?: unknown;
    branchId?: string | null;
  }>,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      companyId: actor.companyId,
      branchId: input.branchId ?? null,
      actorUserId: actor.userId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason,
      ...(input.before === undefined ? {} : { before: auditJson(input.before) }),
      ...(input.after === undefined ? {} : { after: auditJson(input.after) }),
      requestId: metadata.requestId,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    },
  });
}

async function lockBranchSalesKpiKey(tx: Transaction, key: string): Promise<void> {
  await tx.$queryRaw`
    SELECT 1::integer AS "locked"
    FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))
  `;
}

function monthContext(month: string) {
  const days = enumerateBusinessMonth(month);
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) {
    throw new DomainError("VALIDATION_ERROR", "Tháng không hợp lệ.");
  }
  const monthDate = parseBusinessDate(first.businessDate);
  const end = parseBusinessDate(last.businessDate);
  end.setUTCDate(end.getUTCDate() + 1);
  const previousMonthDate = new Date(monthDate);
  previousMonthDate.setUTCMonth(previousMonthDate.getUTCMonth() - 1);
  return {
    monthDate,
    end,
    previousMonthDate,
    previousMonth: previousMonthDate.toISOString().slice(0, 7),
  };
}

function formatMonth(value: Date): string {
  return value.toISOString().slice(0, 7);
}

function defaultPolicyConfiguration(): BranchSalesKpiPolicyConfig {
  return {
    kind: POLICY_TYPE,
    roundingMode: "CEILING",
    roundingUnit: 1,
    growthBands: DEFAULT_BRANCH_SALES_KPI_POLICY.growthBands.map((band) => ({ ...band })),
    gradeBands: DEFAULT_BRANCH_SALES_KPI_POLICY.gradeBands.map((band) => ({
      ...band,
      name: band.name,
      displayOrder: band.displayOrder,
    })),
  };
}

function parsePolicyConfiguration(value: Prisma.JsonValue | null): BranchSalesKpiPolicyConfig {
  const parsed = branchSalesKpiPolicyConfigSchema.safeParse(value);
  if (!parsed.success) {
    throw new DomainError("VALIDATION_ERROR", "Cấu hình KPI doanh số cơ sở không hợp lệ.", {
      issues: parsed.error.issues,
    });
  }
  try {
    validateBranchSalesKpiPolicy(parsed.data);
  } catch (error) {
    if (error instanceof BranchSalesKpiValidationError) {
      throw new DomainError("VALIDATION_ERROR", error.message);
    }
    throw error;
  }
  return parsed.data;
}

function policyVersionDto(record: PolicyVersionRecord): BranchSalesKpiPolicyVersionDto {
  const today = toBusinessDateString(new Date());
  const effectiveFrom = record.effectiveFrom?.toISOString().slice(0, 10) ?? null;
  const effectiveTo = record.effectiveTo?.toISOString().slice(0, 10) ?? null;
  const status: RuleVersionStatus =
    record.status === "DRAFT" || record.status === "RETIRED"
      ? record.status
      : effectiveTo && effectiveTo <= today
        ? "RETIRED"
        : effectiveFrom && effectiveFrom > today
          ? "SCHEDULED"
          : "ACTIVE";
  return {
    id: record.id,
    versionNo: record.versionNo,
    status,
    effectiveFrom,
    effectiveTo,
    notes: record.notes,
    rowVersion: record.rowVersion,
    configuration: parsePolicyConfiguration(record.configuration),
    createdAt: record.createdAt.toISOString(),
    publishedAt: record.publishedAt?.toISOString() ?? null,
  };
}

function policyAuditShape(record: PolicyVersionRecord) {
  return {
    id: record.id,
    versionNo: record.versionNo,
    status: record.status,
    effectiveFrom: record.effectiveFrom?.toISOString().slice(0, 10) ?? null,
    effectiveTo: record.effectiveTo?.toISOString().slice(0, 10) ?? null,
    notes: record.notes,
    rowVersion: record.rowVersion,
    configuration: parsePolicyConfiguration(record.configuration),
  };
}

async function getPolicySetId(tx: Transaction, companyId: string): Promise<string | null> {
  const sets = await tx.ruleSet.findMany({
    where: { companyId, type: POLICY_TYPE, managementMode: "VERSIONED" },
    select: { id: true },
    take: 2,
  });
  if (sets.length > 1) {
    throw new DomainError("CONFLICT", "Công ty có nhiều bộ rule KPI doanh số cơ sở.");
  }
  return sets[0]?.id ?? null;
}

async function findEffectivePolicy(
  tx: Transaction,
  companyId: string,
  effectiveDate: Date,
): Promise<PolicyVersionRecord & { configuration: Prisma.JsonValue | null }> {
  const versions = await tx.ruleVersion.findMany({
    where: {
      companyId,
      ruleSet: { companyId, type: POLICY_TYPE, managementMode: "VERSIONED" },
      status: { not: "DRAFT" },
      effectiveFrom: { lte: effectiveDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: effectiveDate } }],
    },
    select: policyVersionSelect,
    take: 2,
  });
  if (versions.length !== 1) {
    throw new DomainError(
      "VALIDATION_ERROR",
      versions.length === 0
        ? "Chưa có rule KPI doanh số cơ sở hiệu lực cho tháng này."
        : "Có nhiều rule KPI doanh số cơ sở cùng hiệu lực cho tháng này.",
    );
  }
  parsePolicyConfiguration(versions[0]!.configuration);
  return versions[0]!;
}

export async function getBranchSalesKpiPolicy(
  actor: ActorContext,
): Promise<BranchSalesKpiPolicyDto> {
  requireGeneralManager(actor, "branch-sales-kpi:policy:read");
  const sets = await prisma.ruleSet.findMany({
    where: { companyId: actor.companyId, type: POLICY_TYPE, managementMode: "VERSIONED" },
    select: {
      id: true,
      name: true,
      versions: { select: policyVersionSelect, orderBy: { versionNo: "desc" } },
    },
    take: 2,
  });
  if (sets.length > 1) {
    throw new DomainError("CONFLICT", "Công ty có nhiều bộ rule KPI doanh số cơ sở.");
  }
  const set = sets[0];
  return {
    ruleSetId: set?.id ?? null,
    ruleSetName: set?.name ?? POLICY_NAME,
    versions: set?.versions.map(policyVersionDto) ?? [],
  };
}

export async function createBranchSalesKpiPolicyDraft(
  actor: ActorContext,
  input: BranchSalesKpiPolicyDraftCreateInput,
  metadata: RequestMetadata,
): Promise<BranchSalesKpiPolicyVersionDto> {
  requireGeneralManager(actor, "branch-sales-kpi:policy:write");
  const created = await prisma
    .$transaction(async (tx) => {
      await lockBranchSalesKpiKey(tx, `branch-sales-kpi-policy:${actor.companyId}`);
      let ruleSetId = await getPolicySetId(tx, actor.companyId);
      if (!ruleSetId) {
        const set = await tx.ruleSet.create({
          data: {
            companyId: actor.companyId,
            type: POLICY_TYPE,
            managementMode: "VERSIONED",
            name: POLICY_NAME,
            createdByUserId: actor.userId,
          },
        });
        ruleSetId = set.id;
      }
      const source = input.cloneFromVersionId
        ? await tx.ruleVersion.findFirst({
            where: {
              id: input.cloneFromVersionId,
              companyId: actor.companyId,
              ruleSetId,
            },
            select: policyVersionSelect,
          })
        : null;
      if (input.cloneFromVersionId && !source) {
        throw new DomainError("NOT_FOUND", "Không tìm thấy rule version nguồn.");
      }
      const latest = await tx.ruleVersion.aggregate({
        where: { companyId: actor.companyId, ruleSetId },
        _max: { versionNo: true },
      });
      const configuration = source
        ? parsePolicyConfiguration(source.configuration)
        : defaultPolicyConfiguration();
      const version = await tx.ruleVersion.create({
        data: {
          companyId: actor.companyId,
          ruleSetId,
          versionNo: (latest._max.versionNo ?? 0) + 1,
          status: "DRAFT",
          notes: input.notes ?? source?.notes ?? null,
          configuration: auditJson(configuration),
          clonedFromVersionId: source?.id ?? null,
          createdByUserId: actor.userId,
        },
        select: policyVersionSelect,
      });
      await tx.ruleSet.update({
        where: { id: ruleSetId, companyId: actor.companyId },
        data: { version: { increment: 1 } },
      });
      await appendAudit(tx, actor, metadata, {
        action: "branch_sales_kpi.policy.clone_draft",
        entityType: "RuleVersion",
        entityId: version.id,
        reason: input.reason,
        after: policyAuditShape(version),
      });
      return version;
    })
    .catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new DomainError("CONFLICT", "Rule draft đã được tạo bởi yêu cầu khác.");
      }
      throw error;
    });
  return policyVersionDto(created);
}

export async function updateBranchSalesKpiPolicyDraft(
  actor: ActorContext,
  id: string,
  input: BranchSalesKpiPolicyDraftUpdateInput,
  metadata: RequestMetadata,
): Promise<BranchSalesKpiPolicyVersionDto> {
  requireGeneralManager(actor, "branch-sales-kpi:policy:write");
  parsePolicyConfiguration(input.configuration as unknown as Prisma.JsonValue);
  const updated = await prisma.$transaction(async (tx) => {
    const before = await tx.ruleVersion.findFirst({
      where: {
        id,
        companyId: actor.companyId,
        ruleSet: { companyId: actor.companyId, type: POLICY_TYPE, managementMode: "VERSIONED" },
      },
      select: policyVersionSelect,
    });
    if (!before) throw new DomainError("NOT_FOUND", "Không tìm thấy rule version.");
    if (before.status !== "DRAFT") {
      throw new DomainError("CONFLICT", "Rule đã publish là bất biến; hãy clone draft mới.");
    }
    const result = await tx.ruleVersion.updateMany({
      where: { id, companyId: actor.companyId, status: "DRAFT", rowVersion: input.rowVersion },
      data: {
        configuration: auditJson(input.configuration),
        notes: input.notes,
        rowVersion: { increment: 1 },
      },
    });
    if (result.count !== 1) {
      throw new DomainError("CONFLICT", "Draft rule đã được cập nhật bởi người khác.");
    }
    const after = await tx.ruleVersion.findUniqueOrThrow({
      where: { id, companyId: actor.companyId },
      select: policyVersionSelect,
    });
    await appendAudit(tx, actor, metadata, {
      action: "branch_sales_kpi.policy.update_draft",
      entityType: "RuleVersion",
      entityId: id,
      reason: input.reason,
      before: policyAuditShape(before),
      after: policyAuditShape(after),
    });
    return after;
  });
  return policyVersionDto(updated);
}

function publishedStatus(effectiveFrom: string, now: Date): RuleVersionStatus {
  return effectiveFrom > toBusinessDateString(now) ? "SCHEDULED" : "ACTIVE";
}

export async function publishBranchSalesKpiPolicyVersion(
  actor: ActorContext,
  id: string,
  input: BranchSalesKpiPolicyPublishInput,
  metadata: RequestMetadata,
  now = new Date(),
): Promise<BranchSalesKpiPolicyVersionDto> {
  requireGeneralManager(actor, "branch-sales-kpi:policy:write");
  const effectiveFrom = parseBusinessDate(input.effectiveFrom);
  const effectiveTo = input.effectiveTo ? parseBusinessDate(input.effectiveTo) : null;
  try {
    const updated = await prisma.$transaction(async (tx) => {
      await lockBranchSalesKpiKey(tx, `branch-sales-kpi-policy:${actor.companyId}`);
      const before = await tx.ruleVersion.findFirst({
        where: {
          id,
          companyId: actor.companyId,
          ruleSet: { companyId: actor.companyId, type: POLICY_TYPE, managementMode: "VERSIONED" },
        },
        select: policyVersionSelect,
      });
      if (!before) throw new DomainError("NOT_FOUND", "Không tìm thấy rule version.");
      if (before.status !== "DRAFT") {
        throw new DomainError("CONFLICT", "Chỉ draft mới có thể publish.");
      }
      parsePolicyConfiguration(before.configuration);
      const overlap = await tx.ruleVersion.findFirst({
        where: {
          companyId: actor.companyId,
          id: { not: id },
          ruleSet: { companyId: actor.companyId, type: POLICY_TYPE },
          status: { not: "DRAFT" },
          ...(effectiveTo ? { effectiveFrom: { lt: effectiveTo } } : {}),
          OR: [{ effectiveTo: null }, { effectiveTo: { gt: effectiveFrom } }],
        },
        select: { versionNo: true },
      });
      if (overlap) {
        throw new DomainError("CONFLICT", `Khoảng hiệu lực trùng version ${overlap.versionNo}.`);
      }
      const result = await tx.ruleVersion.updateMany({
        where: { id, companyId: actor.companyId, status: "DRAFT", rowVersion: input.rowVersion },
        data: {
          status: publishedStatus(input.effectiveFrom, now),
          effectiveFrom,
          effectiveTo,
          publishedByUserId: actor.userId,
          publishedAt: now,
          rowVersion: { increment: 1 },
        },
      });
      if (result.count !== 1) {
        throw new DomainError("CONFLICT", "Draft rule đã được cập nhật bởi người khác.");
      }
      const after = await tx.ruleVersion.findUniqueOrThrow({
        where: { id, companyId: actor.companyId },
        select: policyVersionSelect,
      });
      await appendAudit(tx, actor, metadata, {
        action: "branch_sales_kpi.policy.publish",
        entityType: "RuleVersion",
        entityId: id,
        reason: input.reason,
        before: policyAuditShape(before),
        after: policyAuditShape(after),
      });
      return after;
    });
    return policyVersionDto(updated);
  } catch (error) {
    if (isRuleVersionConstraintConflict(error)) {
      throw new DomainError("CONFLICT", "Khoảng hiệu lực trùng rule đã publish.");
    }
    throw error;
  }
}

export async function retireBranchSalesKpiPolicyVersion(
  actor: ActorContext,
  id: string,
  input: BranchSalesKpiPolicyRetireInput,
  metadata: RequestMetadata,
): Promise<BranchSalesKpiPolicyVersionDto> {
  requireGeneralManager(actor, "branch-sales-kpi:policy:write");
  const effectiveTo = parseBusinessDate(input.effectiveTo);
  const updated = await prisma.$transaction(async (tx) => {
    await lockBranchSalesKpiKey(tx, `branch-sales-kpi-policy:${actor.companyId}`);
    const before = await tx.ruleVersion.findFirst({
      where: {
        id,
        companyId: actor.companyId,
        ruleSet: { companyId: actor.companyId, type: POLICY_TYPE, managementMode: "VERSIONED" },
      },
      select: policyVersionSelect,
    });
    if (!before) throw new DomainError("NOT_FOUND", "Không tìm thấy rule version.");
    if (
      (before.status !== "ACTIVE" && before.status !== "SCHEDULED") ||
      !before.effectiveFrom ||
      effectiveTo <= before.effectiveFrom ||
      (before.effectiveTo && effectiveTo > before.effectiveTo)
    ) {
      throw new DomainError("VALIDATION_ERROR", "Ngày retire nằm ngoài khoảng hiệu lực.");
    }
    const invalidatedPlan = await tx.branchSalesKpiPlan.findFirst({
      where: {
        companyId: actor.companyId,
        ruleVersionId: id,
        status: { in: ["PUBLISHED", "SUPERSEDED"] },
        businessMonth: { gte: effectiveTo },
      },
      select: { businessMonth: true, revision: true },
      orderBy: { businessMonth: "asc" },
    });
    if (invalidatedPlan) {
      throw new DomainError(
        "CONFLICT",
        `Không thể retire trước kế hoạch đã phát hành tháng ${formatMonth(invalidatedPlan.businessMonth)} revision ${invalidatedPlan.revision}.`,
      );
    }
    const result = await tx.ruleVersion.updateMany({
      where: {
        id,
        companyId: actor.companyId,
        status: { in: ["ACTIVE", "SCHEDULED"] },
        rowVersion: input.rowVersion,
      },
      data: { status: "RETIRED", effectiveTo, rowVersion: { increment: 1 } },
    });
    if (result.count !== 1) {
      throw new DomainError("CONFLICT", "Rule version đã được cập nhật bởi người khác.");
    }
    const after = await tx.ruleVersion.findUniqueOrThrow({
      where: { id, companyId: actor.companyId },
      select: policyVersionSelect,
    });
    await appendAudit(tx, actor, metadata, {
      action: "branch_sales_kpi.policy.retire",
      entityType: "RuleVersion",
      entityId: id,
      reason: input.reason,
      before: policyAuditShape(before),
      after: policyAuditShape(after),
    });
    return after;
  });
  return policyVersionDto(updated);
}

function calculationOrDomainError(input: Parameters<typeof calculateBranchSalesKpiTarget>[0]) {
  try {
    return calculateBranchSalesKpiTarget(input);
  } catch (error) {
    if (error instanceof BranchSalesKpiValidationError) {
      throw new DomainError("VALIDATION_ERROR", error.message);
    }
    throw error;
  }
}

function resultCalculationOrDomainError(
  actualAmount: bigint,
  targetAmount: bigint,
  gradeBands: BranchSalesKpiPolicyConfig["gradeBands"],
) {
  try {
    return {
      completionBps: calculateCompletionBasisPoints(actualAmount, targetAmount),
      grade: classifyBranchSalesKpiGrade(actualAmount, targetAmount, gradeBands),
    };
  } catch (error) {
    if (error instanceof BranchSalesKpiValidationError) {
      throw new DomainError("VALIDATION_ERROR", error.message);
    }
    throw error;
  }
}

async function managerCandidatesByBranch(
  companyId: string,
  branchIds: readonly string[],
  effectiveDate: Date,
): Promise<ReadonlyMap<string, readonly BranchSalesKpiManagerDto[]>> {
  if (branchIds.length === 0) return new Map();
  const assignments = await prisma.branchAssignment.findMany({
    where: {
      companyId,
      branchId: { in: [...branchIds] },
      assignmentType: { in: ["PRIMARY_MANAGER", "SECONDARY_MANAGER"] },
      archivedAt: null,
      effectiveFrom: { lte: effectiveDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: effectiveDate } }],
      staff: { user: { is: { role: "TRAINING_MANAGER" } } },
    },
    select: {
      branchId: true,
      staff: { select: { id: true, staffCode: true, fullName: true } },
    },
    orderBy: [{ branchId: "asc" }, { staff: { staffCode: "asc" } }],
  });
  const result = new Map<string, BranchSalesKpiManagerDto[]>();
  for (const assignment of assignments) {
    const current = result.get(assignment.branchId) ?? [];
    if (!current.some((manager) => manager.id === assignment.staff.id)) {
      current.push(assignment.staff);
      result.set(assignment.branchId, current);
    }
  }
  return result;
}

async function planDto(record: PlanRecord): Promise<BranchSalesKpiPlanDto> {
  const month = formatMonth(record.businessMonth);
  const candidates = await managerCandidatesByBranch(
    record.companyId,
    record.targets.map((target) => target.branchId),
    record.businessMonth,
  );
  const allComplete = record.targets.every((target) => target.finalTargetAmount !== null);
  const total = allComplete
    ? record.targets.reduce((sum, target) => sum + target.finalTargetAmount!, 0n)
    : null;
  const difference =
    total !== null && record.companyTargetAmount !== null
      ? total - record.companyTargetAmount
      : null;
  const allocationStatus =
    difference === null
      ? "INCOMPLETE"
      : difference < 0n
        ? "BELOW"
        : difference > 0n
          ? "ABOVE"
          : "EQUAL";
  return {
    id: record.id,
    month,
    revision: record.revision,
    status: record.status,
    version: record.version,
    companyTargetAmount: record.companyTargetAmount?.toString() ?? null,
    totalFinalTargetAmount: total?.toString() ?? null,
    allocationDifferenceAmount: difference?.toString() ?? null,
    allocationStatus,
    revenueUnit: record.revenueUnit,
    revenueScale: record.revenueScale,
    currentRevenueUnit: record.company.revenueUnit,
    currentRevenueScale: record.company.revenueScale,
    ruleVersion: { id: record.ruleVersion.id, versionNo: record.ruleVersion.versionNo },
    targets: record.targets.map((target) => ({
      id: target.id,
      branch: target.branch,
      responsibleManager: target.responsibleManager,
      managerCandidates: (() => {
        const available = candidates.get(target.branchId) ?? [];
        return target.responsibleManager &&
          !available.some((manager) => manager.id === target.responsibleManager!.id)
          ? [target.responsibleManager, ...available]
          : available;
      })(),
      sourceType:
        target.inputSource === "PREVIOUS_CLOSED_RESULT"
          ? "PREVIOUS_RESULT"
          : target.inputSource === "MANUAL_BASELINE"
            ? "MANUAL_BASELINE"
            : target.inputSource === "MANUAL_TARGET"
              ? "MANUAL_TARGET"
              : null,
      previousTargetAmount: target.previousTargetAmount?.toString() ?? null,
      previousActualAmount: target.previousActualAmount?.toString() ?? null,
      baselineReason: target.manualBaselineReason,
      completionBps: target.completionBps?.toString() ?? null,
      growthBandCode: target.growthBandCode,
      growthRateBps: target.growthRateBps,
      formulaTargetAmount: target.formulaTargetAmount?.toString() ?? null,
      directorOverrideAmount: target.directorOverrideAmount?.toString() ?? null,
      directorOverrideReason: target.directorOverrideReason,
      finalTargetAmount: target.finalTargetAmount?.toString() ?? null,
      status:
        target.finalTargetAmount === null
          ? "MISSING_BASELINE"
          : target.directorOverrideAmount !== null
            ? "OVERRIDDEN"
            : "READY",
    })),
    publishedAt: record.publishedAt?.toISOString() ?? null,
    resultsClosed:
      record.targets.length > 0 && record.targets.every((target) => target.results.length === 1),
  };
}

async function loadPlan(companyId: string, id: string): Promise<PlanRecord> {
  const record = await prisma.branchSalesKpiPlan.findFirst({
    where: { id, companyId },
    include: planInclude,
  });
  if (!record) throw new DomainError("NOT_FOUND", "Không tìm thấy kế hoạch KPI cơ sở.");
  return record;
}

async function lockBranchSalesKpiPlan(
  tx: Transaction,
  companyId: string,
  id: string,
): Promise<boolean> {
  const locked = await tx.$queryRaw<readonly { id: string }[]>(Prisma.sql`
    SELECT "id"
    FROM "branch_sales_kpi_plans"
    WHERE "id" = CAST(${id} AS uuid)
      AND "companyId" = CAST(${companyId} AS uuid)
    FOR UPDATE
  `);
  return locked.length === 1;
}

async function loadLockedPublishedBaselinePlan(
  tx: Transaction,
  companyId: string,
  businessMonth: Date,
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const candidate = await tx.branchSalesKpiPlan.findFirst({
      where: { companyId, businessMonth, status: "PUBLISHED" },
      select: { id: true },
    });
    if (!candidate) return null;
    if (!(await lockBranchSalesKpiPlan(tx, companyId, candidate.id))) continue;

    const current = await tx.branchSalesKpiPlan.findFirst({
      where: { id: candidate.id, companyId, businessMonth, status: "PUBLISHED" },
      include: {
        targets: {
          include: {
            results: {
              where: { status: "CLOSED" },
              orderBy: { revision: "desc" },
              take: 1,
            },
          },
        },
      },
    });
    if (current) return current;
  }

  throw new DomainError("CONFLICT", "Kế hoạch kỳ trước đang được cập nhật; vui lòng đồng bộ lại.");
}

export async function listBranchSalesKpiPlans(
  actor: ActorContext,
  query: BranchSalesKpiPlanListQuery,
): Promise<readonly BranchSalesKpiPlanDto[]> {
  requireGeneralManager(actor, "branch-sales-kpi:plan:read");
  const monthDate = query.month ? monthContext(query.month).monthDate : undefined;
  const records = await prisma.branchSalesKpiPlan.findMany({
    where: {
      companyId: actor.companyId,
      ...(monthDate ? { businessMonth: monthDate } : {}),
    },
    include: planInclude,
    orderBy: [{ businessMonth: "desc" }, { revision: "desc" }],
  });
  return Promise.all(records.map(planDto));
}

export async function getBranchSalesKpiPlan(
  actor: ActorContext,
  id: string,
): Promise<BranchSalesKpiPlanDto> {
  requireGeneralManager(actor, "branch-sales-kpi:plan:read");
  return planDto(await loadPlan(actor.companyId, id));
}

async function assignedManagersForDraft(
  tx: Transaction,
  companyId: string,
  branchIds: readonly string[],
  effectiveDate: Date,
) {
  const assignments = await tx.branchAssignment.findMany({
    where: {
      companyId,
      branchId: { in: [...branchIds] },
      assignmentType: { in: ["PRIMARY_MANAGER", "SECONDARY_MANAGER"] },
      archivedAt: null,
      effectiveFrom: { lte: effectiveDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: effectiveDate } }],
      staff: { user: { is: { role: "TRAINING_MANAGER" } } },
    },
    select: { branchId: true, staffId: true, assignmentType: true },
  });
  const all = new Map<string, Set<string>>();
  const primary = new Map<string, Set<string>>();
  for (const assignment of assignments) {
    const values = all.get(assignment.branchId) ?? new Set<string>();
    values.add(assignment.staffId);
    all.set(assignment.branchId, values);
    if (assignment.assignmentType === "PRIMARY_MANAGER") {
      const managers = primary.get(assignment.branchId) ?? new Set<string>();
      managers.add(assignment.staffId);
      primary.set(assignment.branchId, managers);
    }
  }
  return { all, primary };
}

export async function createBranchSalesKpiPlan(
  actor: ActorContext,
  input: BranchSalesKpiPlanCreateInput,
  metadata: RequestMetadata,
): Promise<BranchSalesKpiPlanDto> {
  requireGeneralManager(actor, "branch-sales-kpi:plan:write");
  const bounds = monthContext(input.month);
  const id = await prisma
    .$transaction(async (tx) => {
      await lockBranchSalesKpiKey(tx, `branch-sales-kpi-plan:${actor.companyId}:${input.month}`);
      await lockBranchSalesKpiKey(tx, `branch-sales-kpi-policy:${actor.companyId}`);
      const company = await tx.company.findUnique({
        where: { id: actor.companyId },
        select: { id: true, revenueUnit: true, revenueScale: true },
      });
      if (!company) throw new DomainError("NOT_FOUND", "Không tìm thấy công ty.");
      const latest = await tx.branchSalesKpiPlan.findFirst({
        where: { companyId: actor.companyId, businessMonth: bounds.monthDate },
        include: { targets: true },
        orderBy: { revision: "desc" },
      });
      const effectivePolicy = await findEffectivePolicy(tx, actor.companyId, bounds.monthDate);
      const policy = parsePolicyConfiguration(effectivePolicy.configuration);

      if (latest?.status === "DRAFT") {
        const ruleVersionChanged = latest.ruleVersionId !== effectivePolicy.id;
        const revenueSnapshotChanged =
          latest.sourcePlanId === null &&
          (latest.revenueUnit !== company.revenueUnit ||
            latest.revenueScale !== company.revenueScale);
        const nextRevenueUnit = revenueSnapshotChanged ? company.revenueUnit : latest.revenueUnit;
        const nextRevenueScale = revenueSnapshotChanged
          ? company.revenueScale
          : latest.revenueScale;
        const previousPlan =
          latest.sourcePlanId === null
            ? await loadLockedPublishedBaselinePlan(tx, actor.companyId, bounds.previousMonthDate)
            : null;
        const previousSnapshotCompatible =
          previousPlan !== null &&
          previousPlan.revenueUnit === nextRevenueUnit &&
          previousPlan.revenueScale === nextRevenueScale;
        const previousByBranch = new Map(
          previousSnapshotCompatible
            ? previousPlan.targets.map((target) => [target.branchId, target] as const)
            : [],
        );
        const syncablePreviousResultCount = latest.targets.filter((target) => {
          if (target.inputSource !== null && target.inputSource !== "PREVIOUS_CLOSED_RESULT") {
            return false;
          }
          const previous = previousByBranch.get(target.branchId);
          const previousResult = previous?.results[0];
          if (
            previous?.finalTargetAmount === null ||
            previous?.finalTargetAmount === undefined ||
            previousResult === undefined
          ) {
            return false;
          }
          return (
            target.inputSource === null ||
            target.previousTargetAmount !== previous.finalTargetAmount ||
            target.previousActualAmount !== previousResult.finalActualAmount ||
            target.baselineSourceResultId !== previousResult.id
          );
        }).length;
        if (!ruleVersionChanged && !revenueSnapshotChanged && syncablePreviousResultCount === 0) {
          throw new DomainError(
            "CONFLICT",
            "Draft đã dùng rule, đơn vị và baseline kỳ trước mới nhất.",
          );
        }
        const locked = await tx.branchSalesKpiPlan.updateMany({
          where: {
            id: latest.id,
            companyId: actor.companyId,
            status: "DRAFT",
            version: latest.version,
          },
          data: {
            ruleVersionId: effectivePolicy.id,
            revenueUnit: nextRevenueUnit,
            revenueScale: nextRevenueScale,
            ...(revenueSnapshotChanged ? { companyTargetAmount: null } : {}),
            version: { increment: 1 },
          },
        });
        if (locked.count !== 1) {
          throw new DomainError("CONFLICT", "Kế hoạch đã được cập nhật bởi người khác.");
        }
        for (const target of latest.targets) {
          const canReuseFormulaAmounts =
            !revenueSnapshotChanged &&
            (target.inputSource === "PREVIOUS_CLOSED_RESULT" ||
              target.inputSource === "MANUAL_BASELINE") &&
            target.previousTargetAmount !== null &&
            target.previousActualAmount !== null;
          const canReuseManualTarget =
            !revenueSnapshotChanged &&
            target.inputSource === "MANUAL_TARGET" &&
            target.directorOverrideAmount !== null &&
            target.finalTargetAmount !== null;
          const previous = previousByBranch.get(target.branchId);
          const previousResult = previous?.results[0];
          const shouldRefreshPreviousResult =
            target.inputSource === "PREVIOUS_CLOSED_RESULT" &&
            previous?.finalTargetAmount !== null &&
            previous?.finalTargetAmount !== undefined &&
            previousResult !== undefined &&
            (target.previousTargetAmount !== previous.finalTargetAmount ||
              target.previousActualAmount !== previousResult.finalActualAmount ||
              target.baselineSourceResultId !== previousResult.id);
          const canSyncPreviousResult =
            (!canReuseFormulaAmounts || shouldRefreshPreviousResult) &&
            (target.inputSource === null || target.inputSource === "PREVIOUS_CLOSED_RESULT") &&
            previous?.finalTargetAmount !== null &&
            previous?.finalTargetAmount !== undefined &&
            previousResult !== undefined;
          const inputSource = canReuseManualTarget
            ? ("MANUAL_TARGET" as const)
            : canReuseFormulaAmounts && !shouldRefreshPreviousResult
              ? target.inputSource
              : canSyncPreviousResult
                ? ("PREVIOUS_CLOSED_RESULT" as const)
                : null;
          const previousTargetAmount =
            canReuseFormulaAmounts && !shouldRefreshPreviousResult
              ? target.previousTargetAmount
              : canSyncPreviousResult
                ? previous.finalTargetAmount
                : null;
          const previousActualAmount =
            canReuseFormulaAmounts && !shouldRefreshPreviousResult
              ? target.previousActualAmount
              : canSyncPreviousResult
                ? previousResult.finalActualAmount
                : null;
          const canReuseOverride = canReuseFormulaAmounts || canReuseManualTarget;
          const directorOverrideAmount = canReuseOverride ? target.directorOverrideAmount : null;
          const baselineSourceResultId =
            inputSource === "PREVIOUS_CLOSED_RESULT"
              ? canSyncPreviousResult
                ? previousResult.id
                : target.baselineSourceResultId
              : null;
          const calculated =
            previousTargetAmount !== null && previousActualAmount !== null
              ? calculationOrDomainError({
                  previousTargetAmount,
                  previousActualAmount,
                  growthBands: policy.growthBands,
                  directorOverrideAmount,
                })
              : null;
          if (!ruleVersionChanged && !revenueSnapshotChanged && !canSyncPreviousResult) continue;
          await tx.branchSalesKpiTarget.update({
            where: { id: target.id, companyId: actor.companyId },
            data: {
              inputSource,
              baselineSourceResultId,
              previousTargetAmount,
              previousActualAmount,
              completionBps: calculated?.completionBps ?? null,
              growthBandCode: calculated?.growthBandCode ?? null,
              growthRateBps: calculated?.growthRateBps ?? null,
              formulaTargetAmount: calculated?.formulaTargetAmount ?? null,
              directorOverrideAmount,
              directorOverrideReason: canReuseOverride ? target.directorOverrideReason : null,
              directorOverrideByUserId: canReuseOverride ? target.directorOverrideByUserId : null,
              directorOverrideAt: canReuseOverride ? target.directorOverrideAt : null,
              finalTargetAmount: canReuseManualTarget
                ? target.finalTargetAmount
                : (calculated?.finalTargetAmount ?? null),
              manualBaselineReason:
                inputSource === "MANUAL_BASELINE" ? target.manualBaselineReason : null,
              manualBaselineByUserId:
                inputSource === "MANUAL_BASELINE" ? target.manualBaselineByUserId : null,
              manualBaselineAt: inputSource === "MANUAL_BASELINE" ? target.manualBaselineAt : null,
              updatedByUserId: actor.userId,
              version: { increment: 1 },
            },
          });
          await appendAudit(tx, actor, metadata, {
            action:
              !ruleVersionChanged && !revenueSnapshotChanged
                ? "branch_sales_kpi.target.sync_previous_result"
                : "branch_sales_kpi.target.rebase",
            entityType: "BranchSalesKpiTarget",
            entityId: target.id,
            branchId: target.branchId,
            reason: input.reason,
            before: {
              inputSource: target.inputSource,
              baselineSourceResultId: target.baselineSourceResultId,
              previousTargetAmount: target.previousTargetAmount?.toString() ?? null,
              previousActualAmount: target.previousActualAmount?.toString() ?? null,
              completionBps: target.completionBps?.toString() ?? null,
              growthBandCode: target.growthBandCode,
              growthRateBps: target.growthRateBps,
              formulaTargetAmount: target.formulaTargetAmount?.toString() ?? null,
              manualBaselineReason: target.manualBaselineReason,
              manualBaselineByUserId: target.manualBaselineByUserId,
              manualBaselineAt: target.manualBaselineAt?.toISOString() ?? null,
              directorOverrideAmount: target.directorOverrideAmount?.toString() ?? null,
              directorOverrideReason: target.directorOverrideReason,
              directorOverrideByUserId: target.directorOverrideByUserId,
              directorOverrideAt: target.directorOverrideAt?.toISOString() ?? null,
              finalTargetAmount: target.finalTargetAmount?.toString() ?? null,
            },
            after: {
              inputSource,
              baselineSourceResultId,
              previousTargetAmount: previousTargetAmount?.toString() ?? null,
              previousActualAmount: previousActualAmount?.toString() ?? null,
              completionBps: calculated?.completionBps.toString() ?? null,
              growthBandCode: calculated?.growthBandCode ?? null,
              growthRateBps: calculated?.growthRateBps ?? null,
              formulaTargetAmount: calculated?.formulaTargetAmount.toString() ?? null,
              manualBaselineReason:
                inputSource === "MANUAL_BASELINE" ? target.manualBaselineReason : null,
              manualBaselineByUserId:
                inputSource === "MANUAL_BASELINE" ? target.manualBaselineByUserId : null,
              manualBaselineAt:
                inputSource === "MANUAL_BASELINE"
                  ? (target.manualBaselineAt?.toISOString() ?? null)
                  : null,
              directorOverrideAmount: directorOverrideAmount?.toString() ?? null,
              directorOverrideReason: canReuseOverride ? target.directorOverrideReason : null,
              directorOverrideByUserId: canReuseOverride ? target.directorOverrideByUserId : null,
              directorOverrideAt: canReuseOverride
                ? (target.directorOverrideAt?.toISOString() ?? null)
                : null,
              finalTargetAmount: canReuseManualTarget
                ? target.finalTargetAmount?.toString()
                : (calculated?.finalTargetAmount.toString() ?? null),
            },
          });
        }
        await appendAudit(tx, actor, metadata, {
          action:
            !ruleVersionChanged && !revenueSnapshotChanged
              ? "branch_sales_kpi.plan.sync_previous_results"
              : "branch_sales_kpi.plan.rebase",
          entityType: "BranchSalesKpiPlan",
          entityId: latest.id,
          reason: input.reason,
          before: {
            ruleVersionId: latest.ruleVersionId,
            revenueUnit: latest.revenueUnit,
            revenueScale: latest.revenueScale,
            version: latest.version,
          },
          after: {
            ruleVersionId: effectivePolicy.id,
            revenueUnit: nextRevenueUnit,
            revenueScale: nextRevenueScale,
            version: latest.version + 1,
            clearedAmounts: revenueSnapshotChanged,
            syncedPreviousResultCount: syncablePreviousResultCount,
          },
        });
        return latest.id;
      }
      if (latest?.status === "SUPERSEDED") {
        throw new DomainError(
          "CONFLICT",
          "Lịch sử kế hoạch tháng này không có revision hiện hành.",
        );
      }

      const branches = latest
        ? await tx.branch.findMany({
            where: {
              companyId: actor.companyId,
              id: { in: latest.targets.map((t) => t.branchId) },
            },
            select: { id: true },
            orderBy: { code: "asc" },
          })
        : await tx.branch.findMany({
            where: { companyId: actor.companyId, isActive: true },
            select: { id: true },
            orderBy: { code: "asc" },
          });
      if (branches.length === 0) {
        throw new DomainError("VALIDATION_ERROR", "Công ty chưa có cơ sở hoạt động.");
      }

      const previousPlan = latest
        ? null
        : await loadLockedPublishedBaselinePlan(tx, actor.companyId, bounds.previousMonthDate);
      const previousSnapshotCompatible =
        previousPlan !== null &&
        previousPlan.revenueUnit === company.revenueUnit &&
        previousPlan.revenueScale === company.revenueScale;
      const previousByBranch = new Map(
        previousSnapshotCompatible
          ? previousPlan.targets.map((target) => [target.branchId, target] as const)
          : [],
      );
      const assignments = await assignedManagersForDraft(
        tx,
        actor.companyId,
        branches.map((branch) => branch.id),
        bounds.monthDate,
      );

      const plan = await tx.branchSalesKpiPlan.create({
        data: {
          companyId: actor.companyId,
          businessMonth: bounds.monthDate,
          revision: (latest?.revision ?? 0) + 1,
          sourcePlanId: latest?.id ?? null,
          ruleVersionId: effectivePolicy.id,
          revenueUnit: latest?.revenueUnit ?? company.revenueUnit,
          revenueScale: latest?.revenueScale ?? company.revenueScale,
          companyTargetAmount: latest?.companyTargetAmount ?? null,
          status: "DRAFT",
          creationReason: input.reason,
          correctionReason: latest ? input.reason : null,
          createdByUserId: actor.userId,
        },
      });

      for (const branch of branches) {
        const source = latest?.targets.find((target) => target.branchId === branch.id);
        const previous = previousByBranch.get(branch.id);
        const previousResult = previous?.results[0];
        const primary = [...(assignments.primary.get(branch.id) ?? [])];
        const managerId =
          source?.responsibleManagerStaffId ?? (primary.length === 1 ? primary[0]! : null);
        const carriesManualTarget = source?.inputSource === "MANUAL_TARGET";
        let calculated: ReturnType<typeof calculateBranchSalesKpiTarget> | null = null;
        if (
          source?.previousTargetAmount !== null &&
          source?.previousActualAmount !== null &&
          source?.previousTargetAmount !== undefined &&
          source?.previousActualAmount !== undefined
        ) {
          calculated = calculationOrDomainError({
            previousTargetAmount: source.previousTargetAmount,
            previousActualAmount: source.previousActualAmount,
            growthBands: policy.growthBands,
            directorOverrideAmount: source.directorOverrideAmount,
          });
        } else if (!source && previous?.finalTargetAmount && previousResult) {
          calculated = calculationOrDomainError({
            previousTargetAmount: previous.finalTargetAmount,
            previousActualAmount: previousResult.finalActualAmount,
            growthBands: policy.growthBands,
          });
        }
        await tx.branchSalesKpiTarget.create({
          data: source
            ? {
                companyId: actor.companyId,
                branchId: branch.id,
                planId: plan.id,
                responsibleManagerStaffId: managerId,
                inputSource: source.inputSource,
                baselineSourceResultId: source.baselineSourceResultId,
                previousTargetAmount: source.previousTargetAmount,
                previousActualAmount: source.previousActualAmount,
                completionBps: calculated?.completionBps ?? null,
                growthBandCode: calculated?.growthBandCode ?? null,
                growthRateBps: calculated?.growthRateBps ?? null,
                formulaTargetAmount: calculated?.formulaTargetAmount ?? null,
                directorOverrideAmount: source.directorOverrideAmount,
                directorOverrideReason: source.directorOverrideReason,
                directorOverrideByUserId: source.directorOverrideByUserId,
                directorOverrideAt: source.directorOverrideAt,
                finalTargetAmount: carriesManualTarget
                  ? source.finalTargetAmount
                  : (calculated?.finalTargetAmount ?? null),
                manualBaselineReason: source.manualBaselineReason,
                manualBaselineByUserId: source.manualBaselineByUserId,
                manualBaselineAt: source.manualBaselineAt,
                createdByUserId: actor.userId,
                updatedByUserId: actor.userId,
              }
            : {
                companyId: actor.companyId,
                branchId: branch.id,
                planId: plan.id,
                responsibleManagerStaffId: managerId,
                inputSource: calculated ? "PREVIOUS_CLOSED_RESULT" : null,
                baselineSourceResultId: calculated ? (previousResult?.id ?? null) : null,
                previousTargetAmount: previous?.finalTargetAmount ?? null,
                previousActualAmount: previousResult?.finalActualAmount ?? null,
                completionBps: calculated?.completionBps ?? null,
                growthBandCode: calculated?.growthBandCode ?? null,
                growthRateBps: calculated?.growthRateBps ?? null,
                formulaTargetAmount: calculated?.formulaTargetAmount ?? null,
                finalTargetAmount: calculated?.finalTargetAmount ?? null,
                createdByUserId: actor.userId,
                updatedByUserId: actor.userId,
              },
        });
      }
      await appendAudit(tx, actor, metadata, {
        action: latest ? "branch_sales_kpi.plan.create_revision" : "branch_sales_kpi.plan.create",
        entityType: "BranchSalesKpiPlan",
        entityId: plan.id,
        reason: input.reason,
        after: {
          month: input.month,
          revision: plan.revision,
          sourcePlanId: plan.sourcePlanId,
          ruleVersionId: plan.ruleVersionId,
          branchCount: branches.length,
          previousSnapshotCompatible,
        },
      });
      return plan.id;
    })
    .catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new DomainError("CONFLICT", "Kế hoạch tháng đã được tạo bởi yêu cầu khác.");
      }
      throw error;
    });
  return planDto(await loadPlan(actor.companyId, id));
}

function sameNullableBigInt(value: bigint | null, input: string | null): boolean {
  return value === (input === null ? null : BigInt(input));
}

function hasCompleteOverrideSnapshot(target: BranchSalesKpiTarget): boolean {
  return target.directorOverrideAmount === null
    ? target.directorOverrideReason === null &&
        target.directorOverrideByUserId === null &&
        target.directorOverrideAt === null
    : Boolean(
        target.directorOverrideReason?.trim() &&
          target.directorOverrideByUserId &&
          target.directorOverrideAt,
      );
}

function isCompleteBranchSalesKpiPublishTarget(target: BranchSalesKpiTarget): boolean {
  if (
    !target.responsibleManagerStaffId ||
    !target.inputSource ||
    target.finalTargetAmount === null
  ) {
    return false;
  }
  if (!hasCompleteOverrideSnapshot(target)) return false;

  if (target.inputSource === "MANUAL_TARGET") {
    return (
      target.baselineSourceResultId === null &&
      target.previousTargetAmount === null &&
      target.previousActualAmount === null &&
      target.completionBps === null &&
      target.growthBandCode === null &&
      target.growthRateBps === null &&
      target.formulaTargetAmount === null &&
      target.manualBaselineReason === null &&
      target.manualBaselineByUserId === null &&
      target.manualBaselineAt === null &&
      target.directorOverrideAmount !== null &&
      target.finalTargetAmount === target.directorOverrideAmount
    );
  }

  const hasFormulaSnapshot =
    target.previousTargetAmount !== null &&
    target.previousActualAmount !== null &&
    target.completionBps !== null &&
    Boolean(target.growthBandCode?.trim()) &&
    target.growthRateBps !== null &&
    target.formulaTargetAmount !== null;
  if (!hasFormulaSnapshot) return false;

  return target.inputSource === "PREVIOUS_CLOSED_RESULT"
    ? target.baselineSourceResultId !== null &&
        target.manualBaselineReason === null &&
        target.manualBaselineByUserId === null &&
        target.manualBaselineAt === null
    : target.baselineSourceResultId === null &&
        Boolean(target.manualBaselineReason?.trim()) &&
        target.manualBaselineByUserId !== null &&
        target.manualBaselineAt !== null;
}

export async function updateBranchSalesKpiPlan(
  actor: ActorContext,
  id: string,
  input: BranchSalesKpiPlanUpdateInput,
  metadata: RequestMetadata,
): Promise<BranchSalesKpiPlanDto> {
  requireGeneralManager(actor, "branch-sales-kpi:plan:write");
  await prisma.$transaction(async (tx) => {
    const before = await tx.branchSalesKpiPlan.findFirst({
      where: { id, companyId: actor.companyId },
      include: {
        company: { select: { revenueUnit: true, revenueScale: true } },
        targets: true,
        ruleVersion: { select: { configuration: true } },
      },
    });
    if (!before) throw new DomainError("NOT_FOUND", "Không tìm thấy kế hoạch KPI cơ sở.");
    if (before.status !== "DRAFT") {
      throw new DomainError("CONFLICT", "Kế hoạch đã publish là bất biến; hãy tạo revision mới.");
    }
    if (
      before.sourcePlanId === null &&
      (before.revenueUnit !== before.company.revenueUnit ||
        before.revenueScale !== before.company.revenueScale)
    ) {
      throw new DomainError(
        "CONFLICT",
        "Đơn vị doanh số của công ty đã thay đổi; hãy đồng bộ draft và nhập lại baseline.",
      );
    }
    if (input.targets.length !== before.targets.length) {
      throw new DomainError("VALIDATION_ERROR", "Phải gửi đủ target của các cơ sở trong kế hoạch.");
    }
    const inputs = new Map<string, (typeof input.targets)[number]>();
    for (const target of input.targets) {
      if (inputs.has(target.branchId)) {
        throw new DomainError("VALIDATION_ERROR", "Cơ sở bị lặp trong kế hoạch.");
      }
      inputs.set(target.branchId, target);
    }
    if (before.targets.some((target) => !inputs.has(target.branchId))) {
      throw new DomainError(
        "VALIDATION_ERROR",
        "Target không thuộc đầy đủ các cơ sở của kế hoạch.",
      );
    }
    const managers = await assignedManagersForDraft(
      tx,
      actor.companyId,
      before.targets.map((target) => target.branchId),
      before.businessMonth,
    );
    const policy = parsePolicyConfiguration(before.ruleVersion.configuration);
    const locked = await tx.branchSalesKpiPlan.updateMany({
      where: { id, companyId: actor.companyId, status: "DRAFT", version: input.version },
      data: {
        companyTargetAmount:
          input.companyTargetAmount === null ? null : BigInt(input.companyTargetAmount),
        version: { increment: 1 },
      },
    });
    if (locked.count !== 1) {
      throw new DomainError("CONFLICT", "Kế hoạch đã được cập nhật bởi người khác.");
    }

    for (const current of before.targets) {
      const target = inputs.get(current.branchId)!;
      if (
        target.responsibleManagerStaffId &&
        target.responsibleManagerStaffId !== current.responsibleManagerStaffId &&
        !managers.all.get(current.branchId)?.has(target.responsibleManagerStaffId)
      ) {
        throw new DomainError("VALIDATION_ERROR", "Quản lý không thuộc cơ sở tại tháng KPI.");
      }
      const manualBaselineRequested =
        target.baselinePreviousTargetAmount !== null ||
        target.baselinePreviousActualAmount !== null;
      const keepClosedResultSnapshot =
        current.inputSource === "PREVIOUS_CLOSED_RESULT" &&
        !manualBaselineRequested &&
        target.directorOverrideAmount === null;
      const baselineSourceResultId = keepClosedResultSnapshot
        ? current.baselineSourceResultId
        : null;
      const previousTargetAmount = keepClosedResultSnapshot
        ? current.previousTargetAmount
        : target.baselinePreviousTargetAmount === null
          ? null
          : BigInt(target.baselinePreviousTargetAmount);
      const previousActualAmount = keepClosedResultSnapshot
        ? current.previousActualAmount
        : target.baselinePreviousActualAmount === null
          ? null
          : BigInt(target.baselinePreviousActualAmount);
      if ((previousTargetAmount === null) !== (previousActualAmount === null)) {
        throw new DomainError("VALIDATION_ERROR", "Baseline phải có đủ KPI và doanh số thực đạt.");
      }
      const overrideAmount =
        target.directorOverrideAmount === null ? null : BigInt(target.directorOverrideAmount);
      const overrideReason = target.directorOverrideReason?.trim() || null;
      if ((overrideAmount === null) !== (overrideReason === null)) {
        throw new DomainError(
          "VALIDATION_ERROR",
          overrideAmount === null
            ? "Không nhập lý do nếu không nhập KPI thủ công."
            : "KPI nhập thủ công phải có lý do.",
        );
      }
      const calculated =
        previousTargetAmount !== null && previousActualAmount !== null
          ? calculationOrDomainError({
              previousTargetAmount,
              previousActualAmount,
              growthBands: policy.growthBands,
              directorOverrideAmount: overrideAmount,
            })
          : null;
      const isManualTarget = calculated === null && overrideAmount !== null;
      const inputSource = keepClosedResultSnapshot
        ? ("PREVIOUS_CLOSED_RESULT" as const)
        : calculated
          ? ("MANUAL_BASELINE" as const)
          : isManualTarget
            ? ("MANUAL_TARGET" as const)
            : null;
      const finalTargetAmount =
        calculated?.finalTargetAmount ?? (isManualTarget ? overrideAmount : null);
      const baselineChanged =
        !keepClosedResultSnapshot &&
        (!sameNullableBigInt(current.previousTargetAmount, target.baselinePreviousTargetAmount) ||
          !sameNullableBigInt(current.previousActualAmount, target.baselinePreviousActualAmount) ||
          current.manualBaselineReason !== target.baselineReason);
      const overrideChanged =
        !sameNullableBigInt(current.directorOverrideAmount, target.directorOverrideAmount) ||
        current.directorOverrideReason !== overrideReason;
      const manualTargetSourceChanged =
        current.inputSource !== inputSource &&
        (current.inputSource === "MANUAL_TARGET" || inputSource === "MANUAL_TARGET");
      const manualBaselineAuditRequired =
        baselineChanged &&
        (current.inputSource === "MANUAL_BASELINE" || inputSource === "MANUAL_BASELINE");
      const managerChanged = current.responsibleManagerStaffId !== target.responsibleManagerStaffId;
      const now = new Date();
      await tx.branchSalesKpiTarget.update({
        where: { id: current.id, companyId: actor.companyId },
        data: {
          responsibleManagerStaffId: target.responsibleManagerStaffId,
          inputSource,
          baselineSourceResultId,
          previousTargetAmount,
          previousActualAmount,
          completionBps: calculated?.completionBps ?? null,
          growthBandCode: calculated?.growthBandCode ?? null,
          growthRateBps: calculated?.growthRateBps ?? null,
          formulaTargetAmount: calculated?.formulaTargetAmount ?? null,
          directorOverrideAmount: overrideAmount,
          directorOverrideReason: overrideReason,
          directorOverrideByUserId:
            overrideAmount === null
              ? null
              : overrideChanged
                ? actor.userId
                : current.directorOverrideByUserId,
          directorOverrideAt:
            overrideAmount === null ? null : overrideChanged ? now : current.directorOverrideAt,
          finalTargetAmount,
          manualBaselineReason: keepClosedResultSnapshot ? null : target.baselineReason,
          manualBaselineByUserId:
            keepClosedResultSnapshot || !calculated
              ? null
              : baselineChanged
                ? actor.userId
                : current.manualBaselineByUserId,
          manualBaselineAt:
            keepClosedResultSnapshot || !calculated
              ? null
              : baselineChanged
                ? now
                : current.manualBaselineAt,
          updatedByUserId: actor.userId,
          version: { increment: 1 },
        },
      });
      if (manualBaselineAuditRequired) {
        await appendAudit(tx, actor, metadata, {
          action: "branch_sales_kpi.target.manual_baseline",
          entityType: "BranchSalesKpiTarget",
          entityId: current.id,
          branchId: current.branchId,
          reason: target.baselineReason ?? input.reason,
          before: {
            previousTargetAmount: current.previousTargetAmount?.toString() ?? null,
            previousActualAmount: current.previousActualAmount?.toString() ?? null,
            reason: current.manualBaselineReason,
          },
          after: {
            previousTargetAmount: previousTargetAmount?.toString() ?? null,
            previousActualAmount: previousActualAmount?.toString() ?? null,
            reason: target.baselineReason,
          },
        });
      }
      if (overrideChanged || manualTargetSourceChanged) {
        await appendAudit(tx, actor, metadata, {
          action:
            current.inputSource === "MANUAL_TARGET" || inputSource === "MANUAL_TARGET"
              ? "branch_sales_kpi.target.manual_target"
              : "branch_sales_kpi.target.override",
          entityType: "BranchSalesKpiTarget",
          entityId: current.id,
          branchId: current.branchId,
          reason: overrideReason ?? input.reason,
          before: {
            amount: current.directorOverrideAmount?.toString() ?? null,
            reason: current.directorOverrideReason,
          },
          after: {
            amount: overrideAmount?.toString() ?? null,
            reason: overrideReason,
          },
        });
      }
      if (managerChanged || baselineChanged || overrideChanged) {
        await appendAudit(tx, actor, metadata, {
          action: "branch_sales_kpi.target.update_draft",
          entityType: "BranchSalesKpiTarget",
          entityId: current.id,
          branchId: current.branchId,
          reason: input.reason,
          before: {
            responsibleManagerStaffId: current.responsibleManagerStaffId,
            inputSource: current.inputSource,
            baselineSourceResultId: current.baselineSourceResultId,
            previousTargetAmount: current.previousTargetAmount?.toString() ?? null,
            previousActualAmount: current.previousActualAmount?.toString() ?? null,
            completionBps: current.completionBps?.toString() ?? null,
            growthBandCode: current.growthBandCode,
            growthRateBps: current.growthRateBps,
            formulaTargetAmount: current.formulaTargetAmount?.toString() ?? null,
            directorOverrideAmount: current.directorOverrideAmount?.toString() ?? null,
            finalTargetAmount: current.finalTargetAmount?.toString() ?? null,
          },
          after: {
            responsibleManagerStaffId: target.responsibleManagerStaffId,
            inputSource,
            baselineSourceResultId,
            previousTargetAmount: previousTargetAmount?.toString() ?? null,
            previousActualAmount: previousActualAmount?.toString() ?? null,
            completionBps: calculated?.completionBps.toString() ?? null,
            growthBandCode: calculated?.growthBandCode ?? null,
            growthRateBps: calculated?.growthRateBps ?? null,
            formulaTargetAmount: calculated?.formulaTargetAmount.toString() ?? null,
            directorOverrideAmount: overrideAmount?.toString() ?? null,
            finalTargetAmount: finalTargetAmount?.toString() ?? null,
          },
        });
      }
    }
    await appendAudit(tx, actor, metadata, {
      action: "branch_sales_kpi.plan.update_draft",
      entityType: "BranchSalesKpiPlan",
      entityId: id,
      reason: input.reason,
      before: {
        version: before.version,
        companyTargetAmount: before.companyTargetAmount?.toString() ?? null,
      },
      after: {
        version: before.version + 1,
        companyTargetAmount: input.companyTargetAmount,
      },
    });
  });
  return planDto(await loadPlan(actor.companyId, id));
}

export async function publishBranchSalesKpiPlan(
  actor: ActorContext,
  id: string,
  input: BranchSalesKpiPlanPublishInput,
  metadata: RequestMetadata,
  now = new Date(),
): Promise<BranchSalesKpiPlanDto> {
  requireGeneralManager(actor, "branch-sales-kpi:plan:write");
  try {
    await prisma.$transaction(async (tx) => {
      await lockBranchSalesKpiKey(tx, `branch-sales-kpi-policy:${actor.companyId}`);
      if (!(await lockBranchSalesKpiPlan(tx, actor.companyId, id))) {
        throw new DomainError("NOT_FOUND", "Không tìm thấy kế hoạch KPI cơ sở.");
      }
      const plan = await tx.branchSalesKpiPlan.findFirst({
        where: { id, companyId: actor.companyId },
        include: {
          company: { select: { revenueUnit: true, revenueScale: true } },
          targets: true,
        },
      });
      if (!plan) throw new DomainError("NOT_FOUND", "Không tìm thấy kế hoạch KPI cơ sở.");
      if (plan.status !== "DRAFT") {
        throw new DomainError("CONFLICT", "Chỉ kế hoạch draft mới có thể publish.");
      }
      if (
        plan.sourcePlanId === null &&
        (plan.revenueUnit !== plan.company.revenueUnit ||
          plan.revenueScale !== plan.company.revenueScale)
      ) {
        throw new DomainError(
          "CONFLICT",
          "Đơn vị doanh số của công ty đã thay đổi; hãy đồng bộ draft trước khi phát hành.",
        );
      }
      if (!plan.companyTargetAmount || plan.companyTargetAmount <= 0n) {
        throw new DomainError("VALIDATION_ERROR", "KPI TikTok toàn công ty phải lớn hơn 0.");
      }
      if (
        plan.targets.length === 0 ||
        plan.targets.some((target) => !isCompleteBranchSalesKpiPublishTarget(target))
      ) {
        throw new DomainError(
          "VALIDATION_ERROR",
          "Mọi cơ sở phải có quản lý và KPI hợp lệ trước khi publish.",
        );
      }
      const effectivePolicy = await findEffectivePolicy(tx, actor.companyId, plan.businessMonth);
      if (effectivePolicy.id !== plan.ruleVersionId) {
        throw new DomainError(
          "CONFLICT",
          "Rule hiệu lực đã thay đổi; hãy đồng bộ draft trước khi phát hành.",
        );
      }
      const policy = parsePolicyConfiguration(effectivePolicy.configuration);
      const managers = await assignedManagersForDraft(
        tx,
        actor.companyId,
        plan.targets.map((target) => target.branchId),
        plan.businessMonth,
      );
      if (
        plan.sourcePlanId === null &&
        plan.targets.some(
          (target) =>
            !target.responsibleManagerStaffId ||
            !managers.all.get(target.branchId)?.has(target.responsibleManagerStaffId),
        )
      ) {
        throw new DomainError(
          "VALIDATION_ERROR",
          "Quản lý chịu trách nhiệm phải còn thuộc cơ sở tại tháng KPI.",
        );
      }
      const previousResultTargets = plan.targets.filter(
        (target) => target.inputSource === "PREVIOUS_CLOSED_RESULT",
      );
      if (plan.sourcePlanId === null && previousResultTargets.length > 0) {
        const previousPlan = await loadLockedPublishedBaselinePlan(
          tx,
          actor.companyId,
          monthContext(formatMonth(plan.businessMonth)).previousMonthDate,
        );
        const previousByBranch = new Map(
          previousPlan?.revenueUnit === plan.revenueUnit &&
          previousPlan.revenueScale === plan.revenueScale
            ? previousPlan.targets.map((target) => [target.branchId, target] as const)
            : [],
        );
        const staleBaseline = previousResultTargets.some((target) => {
          const previous = previousByBranch.get(target.branchId);
          const previousResult = previous?.results[0];
          return (
            previous?.finalTargetAmount === null ||
            previous?.finalTargetAmount === undefined ||
            previousResult === undefined ||
            target.previousTargetAmount !== previous.finalTargetAmount ||
            target.previousActualAmount !== previousResult.finalActualAmount ||
            target.baselineSourceResultId !== previousResult.id
          );
        });
        if (staleBaseline) {
          throw new DomainError(
            "CONFLICT",
            "Baseline kỳ trước đã thay đổi; hãy đồng bộ draft trước khi phát hành.",
          );
        }
      }
      if (
        plan.sourcePlanId !== null &&
        !(await lockBranchSalesKpiPlan(tx, actor.companyId, plan.sourcePlanId))
      ) {
        throw new DomainError("CONFLICT", "Kế hoạch nguồn của revision không còn tồn tại.");
      }
      const previous = await tx.branchSalesKpiPlan.findFirst({
        where: {
          companyId: actor.companyId,
          businessMonth: plan.businessMonth,
          status: "PUBLISHED",
          id: { not: id },
        },
      });
      const sourceTargets = plan.sourcePlanId
        ? await tx.branchSalesKpiTarget.findMany({
            where: { companyId: actor.companyId, planId: plan.sourcePlanId },
            include: {
              results: {
                where: { status: "CLOSED" },
                orderBy: { revision: "desc" },
                take: 1,
              },
            },
          })
        : [];
      const carriedResults = sourceTargets.flatMap((target) =>
        target.results[0] ? [[target.branchId, target.results[0]] as const] : [],
      );
      if (carriedResults.length > 0 && carriedResults.length !== plan.targets.length) {
        throw new DomainError(
          "CONFLICT",
          "Revision nguồn có kết quả không đầy đủ; không thể kế thừa snapshot an toàn.",
        );
      }
      if (previous) {
        await tx.branchSalesKpiPlan.update({
          where: { id: previous.id, companyId: actor.companyId },
          data: {
            status: "SUPERSEDED",
            supersededByUserId: actor.userId,
            supersededAt: now,
            supersedeReason: input.reason,
            version: { increment: 1 },
          },
        });
        await appendAudit(tx, actor, metadata, {
          action: "branch_sales_kpi.plan.supersede",
          entityType: "BranchSalesKpiPlan",
          entityId: previous.id,
          reason: input.reason,
          before: { status: "PUBLISHED", revision: previous.revision },
          after: { status: "SUPERSEDED", replacedByPlanId: id },
        });
      }
      const result = await tx.branchSalesKpiPlan.updateMany({
        where: { id, companyId: actor.companyId, status: "DRAFT", version: input.version },
        data: {
          status: "PUBLISHED",
          publishedByUserId: actor.userId,
          publishedAt: now,
          publishReason: input.reason,
          version: { increment: 1 },
        },
      });
      if (result.count !== 1) {
        throw new DomainError("CONFLICT", "Kế hoạch đã được cập nhật bởi người khác.");
      }
      const carriedByBranch = new Map(carriedResults);
      for (const target of plan.targets) {
        const sourceResult = carriedByBranch.get(target.branchId);
        if (!sourceResult) continue;
        const finalTargetAmount = target.finalTargetAmount!;
        const calculated = resultCalculationOrDomainError(
          sourceResult.finalActualAmount,
          finalTargetAmount,
          policy.gradeBands,
        );
        const carried = await tx.branchSalesKpiResult.create({
          data: {
            companyId: actor.companyId,
            branchId: target.branchId,
            targetId: target.id,
            ruleVersionId: plan.ruleVersionId,
            revision: 1,
            status: "CLOSED",
            sourceActualAmount: sourceResult.sourceActualAmount,
            actualOverrideAmount: sourceResult.actualOverrideAmount,
            actualOverrideReason: sourceResult.actualOverrideReason,
            actualOverrideByUserId: sourceResult.actualOverrideByUserId,
            actualOverrideAt: sourceResult.actualOverrideAt,
            finalActualAmount: sourceResult.finalActualAmount,
            completionBps: calculated.completionBps,
            gradeCode: calculated.grade.code,
            closedByUserId: actor.userId,
            closedAt: now,
            closeReason: input.reason,
          },
        });
        await appendAudit(tx, actor, metadata, {
          action: "branch_sales_kpi.result.carry_to_plan_revision",
          entityType: "BranchSalesKpiResult",
          entityId: carried.id,
          branchId: target.branchId,
          reason: input.reason,
          before: {
            sourcePlanId: plan.sourcePlanId,
            sourceResultId: sourceResult.id,
            finalActualAmount: sourceResult.finalActualAmount.toString(),
          },
          after: {
            planId: plan.id,
            targetId: target.id,
            finalActualAmount: carried.finalActualAmount.toString(),
            completionBps: carried.completionBps.toString(),
            gradeCode: carried.gradeCode,
          },
        });
      }
      await appendAudit(tx, actor, metadata, {
        action: "branch_sales_kpi.plan.publish",
        entityType: "BranchSalesKpiPlan",
        entityId: id,
        reason: input.reason,
        before: { status: "DRAFT", version: plan.version },
        after: {
          status: "PUBLISHED",
          version: plan.version + 1,
          publishedAt: now,
          carriedResultCount: carriedResults.length,
        },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new DomainError("CONFLICT", "Tháng này đã có revision kế hoạch được publish.");
    }
    throw error;
  }
  return planDto(await loadPlan(actor.companyId, id));
}

function gradeCode(value: string): (typeof BRANCH_SALES_KPI_GRADE_CODES)[number] {
  if ((BRANCH_SALES_KPI_GRADE_CODES as readonly string[]).includes(value)) {
    return value as (typeof BRANCH_SALES_KPI_GRADE_CODES)[number];
  }
  throw new DomainError("VALIDATION_ERROR", `Mã xếp loại ${value} không hợp lệ.`);
}

export async function closeBranchSalesKpiPlan(
  actor: ActorContext,
  id: string,
  input: BranchSalesKpiPlanCloseInput,
  metadata: RequestMetadata,
): Promise<BranchSalesKpiReportDto> {
  requireGeneralManager(actor, "branch-sales-kpi:plan:write");
  let month: string;
  try {
    month = await prisma.$transaction(async (tx) => {
      if (!(await lockBranchSalesKpiPlan(tx, actor.companyId, id))) {
        throw new DomainError("NOT_FOUND", "Không tìm thấy kế hoạch KPI cơ sở.");
      }
      const plan = await tx.branchSalesKpiPlan.findFirst({
        where: { id, companyId: actor.companyId },
        include: {
          ruleVersion: { select: { configuration: true } },
          targets: { include: { results: { where: { status: "CLOSED" }, take: 1 } } },
        },
      });
      if (!plan) throw new DomainError("NOT_FOUND", "Không tìm thấy kế hoạch KPI cơ sở.");
      if (plan.status !== "PUBLISHED") {
        throw new DomainError("CONFLICT", "Chỉ kế hoạch đã publish mới có thể đóng kết quả.");
      }
      if (plan.version !== input.version) {
        throw new DomainError("CONFLICT", "Kế hoạch đã được cập nhật bởi người khác.");
      }
      if (
        plan.targets.length === 0 ||
        plan.targets.some((target) => target.finalTargetAmount === null)
      ) {
        throw new DomainError("VALIDATION_ERROR", "Kế hoạch chưa có đủ target đã publish.");
      }
      if (plan.targets.some((target) => target.results.length > 0)) {
        throw new DomainError("CONFLICT", "Kết quả tháng này đã được đóng.");
      }
      const overrides = new Map<string, (typeof input.actualOverrides)[number]>();
      for (const override of input.actualOverrides) {
        if (overrides.has(override.branchId)) {
          throw new DomainError(
            "VALIDATION_ERROR",
            "Cơ sở bị lặp trong danh sách actual override.",
          );
        }
        if (!plan.targets.some((target) => target.branchId === override.branchId)) {
          throw new DomainError("NOT_FOUND", "Không tìm thấy cơ sở trong kế hoạch.");
        }
        overrides.set(override.branchId, override);
      }
      const bounds = monthContext(formatMonth(plan.businessMonth));
      const attendance = await tx.attendanceDay.findMany({
        where: {
          companyId: actor.companyId,
          branchId: { in: plan.targets.map((target) => target.branchId) },
          businessDate: { gte: bounds.monthDate, lt: bounds.end },
          archivedAt: null,
        },
        select: {
          branchId: true,
          liveMetric: {
            select: {
              companyId: true,
              branchId: true,
              revenueAmount: true,
              revenueUnit: true,
              revenueScale: true,
            },
          },
        },
      });
      const sourceActualByBranch = new Map<string, bigint>();
      for (const day of attendance) {
        if (!day.liveMetric) continue;
        if (
          day.liveMetric.companyId !== actor.companyId ||
          day.liveMetric.branchId !== day.branchId ||
          day.liveMetric.revenueUnit !== plan.revenueUnit ||
          day.liveMetric.revenueScale !== plan.revenueScale
        ) {
          throw new DomainError(
            "CONFLICT",
            "Phạm vi hoặc đơn vị doanh số chấm công không khớp snapshot của kế hoạch KPI.",
          );
        }
        sourceActualByBranch.set(
          day.branchId,
          (sourceActualByBranch.get(day.branchId) ?? 0n) + day.liveMetric.revenueAmount,
        );
      }
      const policy = parsePolicyConfiguration(plan.ruleVersion.configuration);
      const now = new Date();
      for (const target of plan.targets) {
        const finalTargetAmount = target.finalTargetAmount!;
        const sourceActualAmount = sourceActualByBranch.get(target.branchId) ?? 0n;
        const override = overrides.get(target.branchId);
        const actualOverrideAmount =
          override?.amount === null || !override ? null : BigInt(override.amount);
        const finalActualAmount = actualOverrideAmount ?? sourceActualAmount;
        const calculated = resultCalculationOrDomainError(
          finalActualAmount,
          finalTargetAmount,
          policy.gradeBands,
        );
        const result = await tx.branchSalesKpiResult.create({
          data: {
            companyId: actor.companyId,
            branchId: target.branchId,
            targetId: target.id,
            ruleVersionId: plan.ruleVersionId,
            revision: 1,
            status: "CLOSED",
            sourceActualAmount,
            actualOverrideAmount,
            actualOverrideReason: override?.reason ?? null,
            actualOverrideByUserId: actualOverrideAmount === null ? null : actor.userId,
            actualOverrideAt: actualOverrideAmount === null ? null : now,
            finalActualAmount,
            completionBps: calculated.completionBps,
            gradeCode: calculated.grade.code,
            closedByUserId: actor.userId,
            closedAt: now,
            closeReason: input.reason,
          },
        });
        await appendAudit(tx, actor, metadata, {
          action: "branch_sales_kpi.result.close",
          entityType: "BranchSalesKpiResult",
          entityId: result.id,
          branchId: target.branchId,
          reason: input.reason,
          after: {
            planId: plan.id,
            targetId: target.id,
            ruleVersionId: plan.ruleVersionId,
            sourceActualAmount: sourceActualAmount.toString(),
            actualOverrideAmount: actualOverrideAmount?.toString() ?? null,
            finalActualAmount: finalActualAmount.toString(),
            completionBps: calculated.completionBps.toString(),
            gradeCode: calculated.grade.code,
          },
        });
        if (actualOverrideAmount !== null) {
          await appendAudit(tx, actor, metadata, {
            action: "branch_sales_kpi.result.actual_override",
            entityType: "BranchSalesKpiResult",
            entityId: result.id,
            branchId: target.branchId,
            reason: override!.reason!,
            before: { sourceActualAmount: sourceActualAmount.toString() },
            after: { actualOverrideAmount: actualOverrideAmount.toString() },
          });
        }
      }
      await appendAudit(tx, actor, metadata, {
        action: "branch_sales_kpi.plan.close_results",
        entityType: "BranchSalesKpiPlan",
        entityId: plan.id,
        reason: input.reason,
        after: {
          month: formatMonth(plan.businessMonth),
          resultCount: plan.targets.length,
          overriddenBranchCount: [...overrides.values()].filter((value) => value.amount !== null)
            .length,
        },
      });
      return formatMonth(plan.businessMonth);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new DomainError("CONFLICT", "Kết quả tháng này đã được đóng bởi yêu cầu khác.");
    }
    throw error;
  }
  return getBranchSalesKpiReport(actor, { month });
}

export async function correctBranchSalesKpiResult(
  actor: ActorContext,
  planId: string,
  input: BranchSalesKpiResultCorrectionInput,
  metadata: RequestMetadata,
): Promise<BranchSalesKpiReportDto> {
  requireGeneralManager(actor, "branch-sales-kpi:plan:write");
  const month = await prisma.$transaction(async (tx) => {
    if (!(await lockBranchSalesKpiPlan(tx, actor.companyId, planId))) {
      throw new DomainError("NOT_FOUND", "Không tìm thấy kế hoạch KPI cơ sở.");
    }
    const target = await tx.branchSalesKpiTarget.findFirst({
      where: { id: input.targetId, companyId: actor.companyId, planId },
      include: {
        plan: { include: { ruleVersion: { select: { configuration: true } } } },
        results: { where: { status: "CLOSED" }, orderBy: { revision: "desc" }, take: 1 },
      },
    });
    if (!target) throw new DomainError("NOT_FOUND", "Không tìm thấy target KPI cơ sở.");
    if (target.plan.status !== "PUBLISHED") {
      throw new DomainError(
        "CONFLICT",
        "Chỉ revision kế hoạch đang được phát hành mới có thể sửa kết quả.",
      );
    }
    if (!target.finalTargetAmount) {
      throw new DomainError("CONFLICT", "Target KPI không có giá trị đã chốt.");
    }
    const current = target.results[0];
    if (!current) throw new DomainError("NOT_FOUND", "Chưa có kết quả đã đóng để sửa.");
    if (current.id !== input.previousResultId) {
      throw new DomainError("CONFLICT", "Kết quả đã có revision mới hơn.");
    }
    const finalActualAmount = BigInt(input.finalActualAmount);
    const policy = parsePolicyConfiguration(target.plan.ruleVersion.configuration);
    const calculated = resultCalculationOrDomainError(
      finalActualAmount,
      target.finalTargetAmount,
      policy.gradeBands,
    );
    const now = new Date();
    const superseded = await tx.branchSalesKpiResult.updateMany({
      where: {
        id: input.previousResultId,
        companyId: actor.companyId,
        status: "CLOSED",
        version: input.previousResultVersion,
      },
      data: {
        status: "SUPERSEDED",
        supersededByUserId: actor.userId,
        supersededAt: now,
        supersedeReason: input.reason,
        version: { increment: 1 },
      },
    });
    if (superseded.count !== 1) {
      throw new DomainError("CONFLICT", "Kết quả đã được cập nhật bởi người khác.");
    }
    const isSourceValue = finalActualAmount === current.sourceActualAmount;
    const corrected = await tx.branchSalesKpiResult.create({
      data: {
        companyId: actor.companyId,
        branchId: target.branchId,
        targetId: target.id,
        ruleVersionId: target.plan.ruleVersionId,
        revision: current.revision + 1,
        sourceResultId: current.id,
        status: "CLOSED",
        sourceActualAmount: current.sourceActualAmount,
        actualOverrideAmount: isSourceValue ? null : finalActualAmount,
        actualOverrideReason: isSourceValue ? null : input.reason,
        actualOverrideByUserId: isSourceValue ? null : actor.userId,
        actualOverrideAt: isSourceValue ? null : now,
        finalActualAmount,
        completionBps: calculated.completionBps,
        gradeCode: calculated.grade.code,
        correctionReason: input.reason,
        closedByUserId: actor.userId,
        closedAt: now,
        closeReason: input.reason,
      },
    });
    await appendAudit(tx, actor, metadata, {
      action: "branch_sales_kpi.result.correct",
      entityType: "BranchSalesKpiResult",
      entityId: corrected.id,
      branchId: target.branchId,
      reason: input.reason,
      before: {
        resultId: current.id,
        revision: current.revision,
        finalActualAmount: current.finalActualAmount.toString(),
        gradeCode: current.gradeCode,
      },
      after: {
        resultId: corrected.id,
        revision: corrected.revision,
        finalActualAmount: corrected.finalActualAmount.toString(),
        gradeCode: corrected.gradeCode,
      },
    });
    return formatMonth(target.plan.businessMonth);
  });
  return getBranchSalesKpiReport(actor, { month });
}

async function authorizedBranchScope(
  actor: ActorContext,
  branchId?: string,
): Promise<readonly string[] | null> {
  requirePermission(actor, "branch-sales-kpi:report:read");
  if (actor.role === "LIVE_EMPLOYEE") {
    throw new DomainError("FORBIDDEN", "Nhân viên không có quyền xem KPI doanh số cơ sở.");
  }
  if (actor.role === "TRAINING_MANAGER") {
    if (branchId && !actor.activeBranchIds.includes(branchId)) {
      throw new DomainError("NOT_FOUND", "Không tìm thấy cơ sở trong phạm vi truy cập.");
    }
    return branchId ? [branchId] : actor.activeBranchIds;
  }
  if (!branchId) return null;
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, companyId: actor.companyId },
    select: { id: true },
  });
  if (!branch) throw new DomainError("NOT_FOUND", "Không tìm thấy cơ sở.");
  return [branchId];
}

async function publishedPlanForScope(
  companyId: string,
  monthDate: Date,
  branchScope: readonly string[] | null,
): Promise<ReportPlanRecord | null> {
  return prisma.branchSalesKpiPlan.findFirst({
    where: { companyId, businessMonth: monthDate, status: "PUBLISHED" },
    include: {
      ...reportPlanInclude,
      targets: {
        ...reportPlanInclude.targets,
        ...(branchScope ? { where: { branchId: { in: [...branchScope] } } } : {}),
      },
    },
  });
}

async function companyRevenueSnapshot(companyId: string) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { revenueUnit: true, revenueScale: true },
  });
  if (!company) throw new DomainError("NOT_FOUND", "Không tìm thấy công ty.");
  return company;
}

export async function getBranchSalesKpiAssignmentForm(
  actor: ActorContext,
  query: BranchSalesKpiAssignmentQuery,
): Promise<BranchSalesKpiAssignmentDto> {
  requirePermission(actor, "branch-sales-kpi:plan:read");
  if (actor.role === "LIVE_EMPLOYEE") {
    throw new DomainError("FORBIDDEN", "Nhân viên không có quyền xem phiếu giao KPI cơ sở.");
  }
  const branchScope = await authorizedBranchScope(actor, query.branchId);
  const bounds = monthContext(query.month);
  const plan = await publishedPlanForScope(actor.companyId, bounds.monthDate, branchScope);
  if (!plan) {
    const company = await companyRevenueSnapshot(actor.companyId);
    return {
      month: query.month,
      status: "NOT_PUBLISHED",
      revenueUnit: company.revenueUnit,
      revenueScale: company.revenueScale,
      rows: [],
    };
  }
  const policy = parsePolicyConfiguration(plan.ruleVersion.configuration);
  return {
    month: query.month,
    status: "PUBLISHED",
    revenueUnit: plan.revenueUnit,
    revenueScale: plan.revenueScale,
    rows: plan.targets.map((target) => {
      if (!target.finalTargetAmount) {
        throw new DomainError("CONFLICT", "Target đã publish thiếu KPI cuối cùng.");
      }
      const names = new Map<string, string>(
        policy.gradeBands.map((band) => [band.code, band.name] as const),
      );
      return {
        targetId: target.id,
        branch: target.branch,
        responsibleManager: target.responsibleManager,
        finalTargetAmount: target.finalTargetAmount.toString(),
        gradeThresholds: buildBranchSalesKpiGradeThresholds(
          target.finalTargetAmount,
          policy.gradeBands,
        ).map((threshold) => ({
          code: gradeCode(threshold.code),
          name: names.get(threshold.code) ?? threshold.code,
          minCompletionBps: threshold.minCompletionBps,
          minimumAmount: threshold.minimumActualAmount.toString(),
        })),
      };
    }),
  };
}

function reportTotals(targets: ReportPlanRecord["targets"]) {
  const targetAmount =
    targets.length === 0
      ? null
      : targets.reduce((sum, target) => sum + (target.finalTargetAmount ?? 0n), 0n);
  const results = targets.flatMap((target) => target.results[0] ?? []);
  const actualAmount =
    results.length === 0
      ? null
      : results.reduce((sum, result) => sum + result.finalActualAmount, 0n);
  const complete = targets.length > 0 && results.length === targets.length;
  return {
    targetAmount,
    actualAmount,
    completionBps:
      complete && targetAmount && actualAmount !== null
        ? (actualAmount * 10_000n) / targetAmount
        : null,
    completeBranchCount: results.length,
    totalBranchCount: targets.length,
  };
}

async function yearSummary(
  actor: ActorContext,
  month: string,
  branchScope: readonly string[] | null,
) {
  const year = Number(month.slice(0, 4));
  const start = parseBusinessDate(`${year.toString().padStart(4, "0")}-01-01`);
  const end = parseBusinessDate(`${(year + 1).toString().padStart(4, "0")}-01-01`);
  const plans = await prisma.branchSalesKpiPlan.findMany({
    where: {
      companyId: actor.companyId,
      businessMonth: { gte: start, lt: end },
      status: "PUBLISHED",
    },
    include: {
      ...reportPlanInclude,
      targets: {
        ...reportPlanInclude.targets,
        ...(branchScope ? { where: { branchId: { in: [...branchScope] } } } : {}),
      },
    },
    orderBy: { businessMonth: "asc" },
  });
  const byMonth = new Map(plans.map((plan) => [formatMonth(plan.businessMonth), plan]));
  return Array.from({ length: 12 }, (_, index) => {
    const currentMonth = `${year.toString().padStart(4, "0")}-${String(index + 1).padStart(2, "0")}`;
    const plan = byMonth.get(currentMonth);
    const totals = plan ? reportTotals(plan.targets) : null;
    return {
      month: currentMonth,
      revenueUnit: plan?.revenueUnit ?? null,
      revenueScale: plan?.revenueScale ?? null,
      totalTargetAmount: totals?.targetAmount?.toString() ?? null,
      totalActualAmount: totals?.actualAmount?.toString() ?? null,
      completionBps: totals?.completionBps?.toString() ?? null,
      completeBranchCount: totals?.completeBranchCount ?? 0,
      totalBranchCount: totals?.totalBranchCount ?? 0,
    };
  });
}

export async function getBranchSalesKpiReport(
  actor: ActorContext,
  query: BranchSalesKpiReportQuery,
): Promise<BranchSalesKpiReportDto> {
  const branchScope = await authorizedBranchScope(actor, query.branchId);
  const bounds = monthContext(query.month);
  const plan = await publishedPlanForScope(actor.companyId, bounds.monthDate, branchScope);
  const snapshot = plan ?? (await companyRevenueSnapshot(actor.companyId));
  const summary = await yearSummary(actor, query.month, branchScope);
  if (!plan) {
    const empty = {
      month: query.month,
      revenueUnit: snapshot.revenueUnit,
      revenueScale: snapshot.revenueScale,
      totals: {
        targetAmount: null,
        actualAmount: null,
        completionBps: null,
        completeBranchCount: 0,
        totalBranchCount: 0,
      },
      yearSummary: summary,
      rows: [],
    } as const;
    return actor.role === "GENERAL_MANAGER"
      ? {
          ...empty,
          scope: "INTERNAL",
          planId: null,
          companyTargetAmount: null,
          allocationDifferenceAmount: null,
        }
      : { ...empty, scope: "BRANCH" };
  }
  const totals = reportTotals(plan.targets);
  const base = {
    month: query.month,
    revenueUnit: plan.revenueUnit,
    revenueScale: plan.revenueScale,
    totals: {
      targetAmount: totals.targetAmount?.toString() ?? null,
      actualAmount: totals.actualAmount?.toString() ?? null,
      completionBps: totals.completionBps?.toString() ?? null,
      completeBranchCount: totals.completeBranchCount,
      totalBranchCount: totals.totalBranchCount,
    },
    yearSummary: summary,
  } as const;
  if (actor.role === "GENERAL_MANAGER") {
    const rows = plan.targets.map((target) => {
      const result = target.results[0];
      if (!target.finalTargetAmount) {
        throw new DomainError("CONFLICT", "Target đã publish thiếu KPI cuối cùng.");
      }
      const formulaTargetAmount = target.formulaTargetAmount;
      return {
        targetId: target.id,
        branch: target.branch,
        responsibleManager: target.responsibleManager,
        finalTargetAmount: target.finalTargetAmount.toString(),
        finalActualAmount: result?.finalActualAmount.toString() ?? null,
        resultId: result?.id ?? null,
        resultRevision: result?.revision ?? null,
        resultVersion: result?.version ?? null,
        completionBps: result?.completionBps.toString() ?? null,
        gradeCode: result ? gradeCode(result.gradeCode) : null,
        varianceAmount: result
          ? (result.finalActualAmount - target.finalTargetAmount).toString()
          : null,
        status: result ? ("CLOSED" as const) : ("WAITING_RESULT" as const),
        formulaTargetAmount: formulaTargetAmount?.toString() ?? null,
        adjustmentBps:
          formulaTargetAmount === null
            ? null
            : (
                ((target.finalTargetAmount - formulaTargetAmount) * 10_000n) /
                formulaTargetAmount
              ).toString(),
        directorOverrideAmount: target.directorOverrideAmount?.toString() ?? null,
        directorOverrideReason: target.directorOverrideReason,
        sourceActualAmount: result?.sourceActualAmount.toString() ?? null,
        actualOverrideAmount: result?.actualOverrideAmount?.toString() ?? null,
        actualOverrideReason: result?.actualOverrideReason ?? null,
        closeReason: result?.closeReason ?? null,
        correctionReason: result?.correctionReason ?? null,
      };
    });
    const allTargets = await prisma.branchSalesKpiTarget.findMany({
      where: { companyId: actor.companyId, planId: plan.id },
      select: { finalTargetAmount: true },
    });
    const allTargetTotal = allTargets.reduce(
      (sum, target) => sum + (target.finalTargetAmount ?? 0n),
      0n,
    );
    return {
      ...base,
      scope: "INTERNAL",
      planId: plan.id,
      companyTargetAmount: plan.companyTargetAmount?.toString() ?? null,
      allocationDifferenceAmount:
        plan.companyTargetAmount === null
          ? null
          : (allTargetTotal - plan.companyTargetAmount).toString(),
      rows,
    };
  }
  return {
    ...base,
    scope: "BRANCH",
    rows: plan.targets.map((target) => {
      const result = target.results[0];
      if (!target.finalTargetAmount) {
        throw new DomainError("CONFLICT", "Target đã publish thiếu KPI cuối cùng.");
      }
      return {
        targetId: target.id,
        branch: target.branch,
        responsibleManager: target.responsibleManager,
        finalTargetAmount: target.finalTargetAmount.toString(),
        finalActualAmount: result?.finalActualAmount.toString() ?? null,
        resultRevision: result?.revision ?? null,
        resultVersion: result?.version ?? null,
        completionBps: result?.completionBps.toString() ?? null,
        gradeCode: result ? gradeCode(result.gradeCode) : null,
        varianceAmount: result
          ? (result.finalActualAmount - target.finalTargetAmount).toString()
          : null,
        status: result ? ("CLOSED" as const) : ("WAITING_RESULT" as const),
      };
    }),
  };
}
