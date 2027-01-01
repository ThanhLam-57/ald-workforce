import { randomUUID } from "node:crypto";

import {
  branchSalesKpiPlanCloseSchema,
  branchSalesKpiPlanUpdateSchema,
  type BranchSalesKpiPlanDto,
  type BranchSalesKpiPlanUpdateInput,
  type BranchSalesKpiPolicyConfig,
} from "@ald/contracts";
import { prisma } from "@ald/db";
import type { ActorContext } from "@ald/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAttendance, updateAttendance } from "./attendance-service";
import {
  closeBranchSalesKpiPlan,
  correctBranchSalesKpiResult,
  createBranchSalesKpiPlan,
  createBranchSalesKpiPolicyDraft,
  getBranchSalesKpiAssignmentForm,
  getBranchSalesKpiPlan,
  getBranchSalesKpiPolicy,
  getBranchSalesKpiReport,
  listBranchSalesKpiPlans,
  publishBranchSalesKpiPlan,
  publishBranchSalesKpiPolicyVersion,
  retireBranchSalesKpiPolicyVersion,
  updateBranchSalesKpiPlan,
  updateBranchSalesKpiPolicyDraft,
} from "./branch-sales-kpi-service";

const runId = randomUUID().slice(0, 8);
const month = "2026-09";
const nextMonth = "2026-10";
const metadata = {
  requestId: `branch-sales-kpi-${runId}`,
  ipAddress: "127.0.0.1",
  userAgent: "vitest",
} as const;

let companyId: string;
let otherCompanyId: string;
let branchAId: string;
let branchBId: string;
let managerAStaffId: string;
let managerBStaffId: string;
let liveAStaffId: string;
let liveBStaffId: string;
let gm: ActorContext;
let managerA: ActorContext;
let managerB: ActorContext;
let employee: ActorContext;
let otherCompanyGm: ActorContext;
let draftPlan: BranchSalesKpiPlanDto;
let completedPlan: BranchSalesKpiPlanDto;
let publishedPlan: BranchSalesKpiPlanDto;
let attendanceA: Awaited<ReturnType<typeof createAttendance>>;

function completePlanInput(
  plan: BranchSalesKpiPlanDto,
  version = plan.version,
): BranchSalesKpiPlanUpdateInput {
  return {
    version,
    companyTargetAmount: "2800",
    reason: "Hoàn thiện kế hoạch KPI doanh số cơ sở",
    targets: plan.targets.map((target) => {
      const isBranchA = target.branch.id === branchAId;
      return {
        branchId: target.branch.id,
        responsibleManagerStaffId: isBranchA ? managerAStaffId : managerBStaffId,
        baselinePreviousTargetAmount: "1000",
        baselinePreviousActualAmount: isBranchA ? "1100" : "1500",
        baselineReason: isBranchA ? "Khởi tạo baseline cơ sở A" : "Khởi tạo baseline cơ sở B",
        directorOverrideAmount: isBranchA ? "1200" : null,
        directorOverrideReason: isBranchA ? "Giám đốc chốt KPI cơ sở A" : null,
      };
    }),
  };
}

function completePlanWithDirectManualTargetInput(
  plan: BranchSalesKpiPlanDto,
): BranchSalesKpiPlanUpdateInput {
  const input = completePlanInput(plan);
  return {
    ...input,
    reason: "Hoàn thiện kế hoạch với KPI nhập trực tiếp",
    targets: input.targets.map((target) =>
      target.branchId === branchAId
        ? {
            ...target,
            baselinePreviousTargetAmount: null,
            baselinePreviousActualAmount: null,
            baselineReason: null,
            directorOverrideAmount: "1200",
            directorOverrideReason: "Giao KPI trực tiếp cho cơ sở A",
          }
        : target,
    ),
  };
}

beforeAll(async () => {
  const [company, otherCompany] = await Promise.all([
    prisma.company.create({
      data: {
        name: `Branch KPI ${runId}`,
        slug: `branch-kpi-${runId}`,
        revenueUnit: "VND",
        revenueScale: 1,
      },
    }),
    prisma.company.create({
      data: {
        name: `Other Branch KPI ${runId}`,
        slug: `other-branch-kpi-${runId}`,
        revenueUnit: "VND",
        revenueScale: 1,
      },
    }),
  ]);
  companyId = company.id;
  otherCompanyId = otherCompany.id;

  const [branchA, branchB] = await Promise.all([
    prisma.branch.create({
      data: { companyId, code: `A-${runId}`, name: "Cơ sở A" },
    }),
    prisma.branch.create({
      data: { companyId, code: `B-${runId}`, name: "Cơ sở B" },
    }),
  ]);
  branchAId = branchA.id;
  branchBId = branchB.id;

  const [gmStaff, managerAStaff, managerBStaff, liveAStaff, liveBStaff, otherGmStaff] =
    await Promise.all([
      prisma.staffMember.create({
        data: {
          companyId,
          staffCode: `GM-${runId}`,
          fullName: "GM Branch KPI",
          jobTitle: "Tổng quản lý",
          employmentCategory: "OFFICIAL",
        },
      }),
      prisma.staffMember.create({
        data: {
          companyId,
          staffCode: `TMA-${runId}`,
          fullName: "Quản lý cơ sở A",
          jobTitle: "Quản lý đào tạo",
          employmentCategory: "OFFICIAL",
        },
      }),
      prisma.staffMember.create({
        data: {
          companyId,
          staffCode: `TMB-${runId}`,
          fullName: "Quản lý cơ sở B",
          jobTitle: "Quản lý đào tạo",
          employmentCategory: "OFFICIAL",
        },
      }),
      prisma.staffMember.create({
        data: {
          companyId,
          staffCode: `LIVEA-${runId}`,
          fullName: "Live cơ sở A",
          jobTitle: "Live",
          employmentCategory: "OFFICIAL",
        },
      }),
      prisma.staffMember.create({
        data: {
          companyId,
          staffCode: `LIVEB-${runId}`,
          fullName: "Live cơ sở B",
          jobTitle: "Live",
          employmentCategory: "OFFICIAL",
        },
      }),
      prisma.staffMember.create({
        data: {
          companyId: otherCompanyId,
          staffCode: `OTHER-GM-${runId}`,
          fullName: "GM công ty khác",
          jobTitle: "Tổng quản lý",
          employmentCategory: "OFFICIAL",
        },
      }),
    ]);
  managerAStaffId = managerAStaff.id;
  managerBStaffId = managerBStaff.id;
  liveAStaffId = liveAStaff.id;
  liveBStaffId = liveBStaff.id;

  const [gmUser, managerAUser, managerBUser, employeeUser, otherGmUser] = await Promise.all([
    prisma.user.create({
      data: {
        companyId,
        staffId: gmStaff.id,
        name: "GM Branch KPI",
        email: `branch-kpi-gm-${runId}@test.local`,
        username: `branch_kpi_gm_${runId}`,
        role: "GENERAL_MANAGER",
      },
    }),
    prisma.user.create({
      data: {
        companyId,
        staffId: managerAStaff.id,
        name: "Quản lý cơ sở A",
        email: `branch-kpi-tma-${runId}@test.local`,
        username: `branch_kpi_tma_${runId}`,
        role: "TRAINING_MANAGER",
      },
    }),
    prisma.user.create({
      data: {
        companyId,
        staffId: managerBStaff.id,
        name: "Quản lý cơ sở B",
        email: `branch-kpi-tmb-${runId}@test.local`,
        username: `branch_kpi_tmb_${runId}`,
        role: "TRAINING_MANAGER",
      },
    }),
    prisma.user.create({
      data: {
        companyId,
        staffId: liveAStaff.id,
        name: "Live cơ sở A",
        email: `branch-kpi-live-${runId}@test.local`,
        username: `branch_kpi_live_${runId}`,
        role: "LIVE_EMPLOYEE",
      },
    }),
    prisma.user.create({
      data: {
        companyId: otherCompanyId,
        staffId: otherGmStaff.id,
        name: "GM công ty khác",
        email: `branch-kpi-other-gm-${runId}@test.local`,
        username: `branch_kpi_other_gm_${runId}`,
        role: "GENERAL_MANAGER",
      },
    }),
  ]);

  gm = {
    userId: gmUser.id,
    companyId,
    staffId: gmStaff.id,
    role: "GENERAL_MANAGER",
    activeBranchIds: [],
  };
  managerA = {
    userId: managerAUser.id,
    companyId,
    staffId: managerAStaff.id,
    role: "TRAINING_MANAGER",
    activeBranchIds: [branchAId],
  };
  managerB = {
    userId: managerBUser.id,
    companyId,
    staffId: managerBStaff.id,
    role: "TRAINING_MANAGER",
    activeBranchIds: [branchBId],
  };
  employee = {
    userId: employeeUser.id,
    companyId,
    staffId: liveAStaff.id,
    role: "LIVE_EMPLOYEE",
    activeBranchIds: [],
  };
  otherCompanyGm = {
    userId: otherGmUser.id,
    companyId: otherCompanyId,
    staffId: otherGmStaff.id,
    role: "GENERAL_MANAGER",
    activeBranchIds: [],
  };

  await Promise.all([
    prisma.branchAssignment.create({
      data: {
        companyId,
        branchId: branchAId,
        staffId: managerAStaff.id,
        assignmentType: "PRIMARY_MANAGER",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    }),
    prisma.branchAssignment.create({
      data: {
        companyId,
        branchId: branchBId,
        staffId: managerBStaff.id,
        assignmentType: "PRIMARY_MANAGER",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    }),
    prisma.branchAssignment.create({
      data: {
        companyId,
        branchId: branchAId,
        staffId: liveAStaff.id,
        assignmentType: "MEMBER",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    }),
    prisma.branchAssignment.create({
      data: {
        companyId,
        branchId: branchBId,
        staffId: liveBStaff.id,
        assignmentType: "MEMBER",
        effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
      },
    }),
  ]);

  attendanceA = await createAttendance(
    gm,
    {
      staffId: liveAStaffId,
      businessDate: "2026-09-10",
      status: "PRESENT",
      workUnits: "1",
      actualLiveMinutes: 180,
      revenueAmount: "800",
    },
    metadata,
  );
  await createAttendance(
    gm,
    {
      staffId: liveBStaffId,
      businessDate: "2026-09-11",
      status: "PRESENT",
      workUnits: "1",
      actualLiveMinutes: 180,
      revenueAmount: "1600",
    },
    metadata,
  );

  const policyDraft = await createBranchSalesKpiPolicyDraft(
    gm,
    { reason: "Khởi tạo rule KPI doanh số cơ sở" },
    metadata,
  );
  await publishBranchSalesKpiPolicyVersion(
    gm,
    policyDraft.id,
    {
      effectiveFrom: "2026-01-01",
      effectiveTo: "2027-01-01",
      rowVersion: policyDraft.rowVersion,
      reason: "Áp dụng rule KPI doanh số cơ sở năm 2026",
    },
    metadata,
    new Date("2026-01-02T00:00:00.000Z"),
  );
  draftPlan = await createBranchSalesKpiPlan(
    gm,
    { month, reason: "Khởi tạo kế hoạch tháng 9" },
    metadata,
  );
}, 30_000);

afterAll(async () => {
  const companyIds = [companyId, otherCompanyId];
  const guardedTables = [
    ["branch_sales_kpi_results", "branch_sales_kpi_results_10_guard"],
    ["branch_sales_kpi_targets", "branch_sales_kpi_targets_10_guard"],
    ["branch_sales_kpi_plans", "branch_sales_kpi_plans_10_guard"],
    ["rule_versions", "rule_versions_published_immutable"],
    ["rule_sets", "branch_sales_kpi_rule_sets_10_guard"],
  ] as const;

  await prisma.$transaction(async (tx) => {
    for (const [table, trigger] of guardedTables) {
      await tx.$executeRawUnsafe(`ALTER TABLE "${table}" DISABLE TRIGGER "${trigger}"`);
    }
    const plans = await tx.branchSalesKpiPlan.findMany({
      where: { companyId: { in: companyIds } },
      select: { id: true },
      orderBy: [{ businessMonth: "desc" }, { revision: "desc" }],
    });
    for (const plan of plans) {
      await tx.branchSalesKpiResult.deleteMany({ where: { target: { planId: plan.id } } });
      await tx.branchSalesKpiTarget.deleteMany({ where: { planId: plan.id } });
      await tx.branchSalesKpiPlan.delete({ where: { id: plan.id } });
    }
    await tx.liveDailyMetric.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.attendanceDay.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.ruleVersion.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.ruleSet.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.$executeRawUnsafe("SET LOCAL ald.audit_cleanup = 'on'");
    await tx.auditLog.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.branchAssignment.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.session.deleteMany({ where: { user: { companyId: { in: companyIds } } } });
    await tx.account.deleteMany({ where: { user: { companyId: { in: companyIds } } } });
    await tx.user.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.branch.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.staffMember.deleteMany({ where: { companyId: { in: companyIds } } });
    await tx.company.deleteMany({ where: { id: { in: companyIds } } });
    for (const [table, trigger] of [...guardedTables].reverse()) {
      await tx.$executeRawUnsafe(`ALTER TABLE "${table}" ENABLE TRIGGER "${trigger}"`);
    }
  });
}, 30_000);

describe.sequential("branch sales KPI service integration", () => {
  it("keeps drafts private, scopes guessed branch IDs, and blocks non-GM mutations", async () => {
    await expect(listBranchSalesKpiPlans(managerA, { month })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const [assignment, report] = await Promise.all([
      getBranchSalesKpiAssignmentForm(managerA, { month }),
      getBranchSalesKpiReport(managerA, { month }),
    ]);
    expect(assignment).toMatchObject({ status: "NOT_PUBLISHED", rows: [] });
    expect(report).toMatchObject({ scope: "BRANCH", rows: [] });

    await expect(
      getBranchSalesKpiAssignmentForm(managerA, { month, branchId: branchBId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      getBranchSalesKpiReport(managerA, { month, branchId: branchBId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      createBranchSalesKpiPlan(
        managerA,
        { month: nextMonth, reason: "Manager không được tạo kế hoạch" },
        metadata,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getBranchSalesKpiPolicy(managerA)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(getBranchSalesKpiAssignmentForm(employee, { month })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(getBranchSalesKpiReport(employee, { month })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("returns NOT_FOUND for a GM from another company on both read and write", async () => {
    await expect(getBranchSalesKpiPlan(otherCompanyGm, draftPlan.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      updateBranchSalesKpiPlan(
        otherCompanyGm,
        draftPlan.id,
        completePlanInput(draftPlan),
        metadata,
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      getBranchSalesKpiReport(otherCompanyGm, { month, branchId: branchAId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("rejects target and actual overrides without a reason at the contract boundary", () => {
    const validUpdate = completePlanInput(draftPlan);
    const targetWithoutReason = validUpdate.targets.map((target) =>
      target.branchId === branchAId ? { ...target, directorOverrideReason: null } : target,
    );
    expect(
      branchSalesKpiPlanUpdateSchema.safeParse({ ...validUpdate, targets: targetWithoutReason })
        .success,
    ).toBe(false);
    expect(
      branchSalesKpiPlanCloseSchema.safeParse({
        version: 1,
        actualOverrides: [{ branchId: branchAId, amount: "900", reason: null }],
        reason: "Đóng kỳ",
      }).success,
    ).toBe(false);
  });

  it("blocks incomplete publish, audits manual baselines, and enforces optimistic locking", async () => {
    await expect(
      publishBranchSalesKpiPlan(
        gm,
        draftPlan.id,
        { version: draftPlan.version, reason: "Không được publish thiếu dữ liệu" },
        metadata,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const directTargetWithoutReason = completePlanWithDirectManualTargetInput(draftPlan);
    await expect(
      updateBranchSalesKpiPlan(
        gm,
        draftPlan.id,
        {
          ...directTargetWithoutReason,
          targets: directTargetWithoutReason.targets.map((target) =>
            target.branchId === branchAId ? { ...target, directorOverrideReason: null } : target,
          ),
        },
        metadata,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    completedPlan = await updateBranchSalesKpiPlan(
      gm,
      draftPlan.id,
      completePlanWithDirectManualTargetInput(draftPlan),
      metadata,
    );
    expect(completedPlan).toMatchObject({
      companyTargetAmount: "2800",
      totalFinalTargetAmount: "2850",
      allocationDifferenceAmount: "50",
      allocationStatus: "ABOVE",
    });
    expect(completedPlan.targets.find((target) => target.branch.id === branchAId)).toMatchObject({
      sourceType: "MANUAL_TARGET",
      previousTargetAmount: null,
      previousActualAmount: null,
      formulaTargetAmount: null,
      directorOverrideAmount: "1200",
      finalTargetAmount: "1200",
    });
    expect(completedPlan.targets.find((target) => target.branch.id === branchBId)).toMatchObject({
      sourceType: "MANUAL_BASELINE",
      formulaTargetAmount: "1650",
      finalTargetAmount: "1650",
    });

    const baselineAudits = await prisma.auditLog.findMany({
      where: { companyId, action: "branch_sales_kpi.target.manual_baseline" },
      orderBy: { branchId: "asc" },
    });
    expect(baselineAudits).toHaveLength(1);
    expect(baselineAudits[0]?.reason).toBe("Khởi tạo baseline cơ sở B");
    expect(
      await prisma.auditLog.findFirst({
        where: {
          companyId,
          branchId: branchAId,
          action: "branch_sales_kpi.target.manual_target",
          reason: "Giao KPI trực tiếp cho cơ sở A",
        },
      }),
    ).not.toBeNull();
    const manualTarget = await prisma.branchSalesKpiTarget.findFirstOrThrow({
      where: { companyId, planId: completedPlan.id, branchId: branchAId },
    });
    await expect(
      prisma.branchSalesKpiTarget.update({
        where: { id: manualTarget.id },
        data: { formulaTargetAmount: 1n, version: { increment: 1 } },
      }),
    ).rejects.toThrow(/manual_target_shape/i);

    await expect(
      updateBranchSalesKpiPlan(
        gm,
        completedPlan.id,
        completePlanInput(completedPlan, draftPlan.version),
        metadata,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("publishes a complete first revision late in its month and keeps its snapshots immutable", async () => {
    const latePublishTime = new Date("2026-09-28T03:00:00.000Z");
    publishedPlan = await publishBranchSalesKpiPlan(
      gm,
      completedPlan.id,
      { version: completedPlan.version, reason: "Chốt giao KPI tháng 9" },
      metadata,
      latePublishTime,
    );
    expect(publishedPlan).toMatchObject({
      status: "PUBLISHED",
      publishedAt: latePublishTime.toISOString(),
    });
    expect(
      await prisma.auditLog.findFirst({
        where: {
          companyId,
          entityId: publishedPlan.id,
          action: "branch_sales_kpi.plan.publish",
          reason: "Chốt giao KPI tháng 9",
        },
      }),
    ).not.toBeNull();
    expect(
      await prisma.branchSalesKpiPlan.count({
        where: {
          companyId,
          businessMonth: new Date("2026-09-01T00:00:00.000Z"),
          status: "PUBLISHED",
        },
      }),
    ).toBe(1);

    await expect(
      updateBranchSalesKpiPlan(gm, publishedPlan.id, completePlanInput(publishedPlan), metadata),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      prisma.branchSalesKpiPlan.update({
        where: { id: publishedPlan.id },
        data: { companyTargetAmount: 1n, version: { increment: 1 } },
      }),
    ).rejects.toThrow(/immutable/i);

    const target = await prisma.branchSalesKpiTarget.findFirstOrThrow({
      where: { companyId, planId: publishedPlan.id, branchId: branchAId },
    });
    await expect(
      prisma.branchSalesKpiTarget.update({
        where: { id: target.id },
        data: { finalTargetAmount: 1n, version: { increment: 1 } },
      }),
    ).rejects.toThrow(/immutable/i);
    await expect(prisma.branchSalesKpiTarget.delete({ where: { id: target.id } })).rejects.toThrow(
      /hard-deleted/i,
    );
  });

  it("returns only published branch-scoped projections and redacts internal TM fields", async () => {
    const [gmAssignment, managerAssignment, managerReport, gmReport] = await Promise.all([
      getBranchSalesKpiAssignmentForm(gm, { month }),
      getBranchSalesKpiAssignmentForm(managerA, { month }),
      getBranchSalesKpiReport(managerA, { month }),
      getBranchSalesKpiReport(gm, { month }),
    ]);
    expect(gmAssignment.rows.map((row) => row.branch.id)).toEqual([branchAId, branchBId]);
    expect(managerAssignment.rows.map((row) => row.branch.id)).toEqual([branchAId]);
    expect(managerReport.scope).toBe("BRANCH");
    expect(managerReport.rows.map((row) => row.branch.id)).toEqual([branchAId]);
    expect(gmReport.scope).toBe("INTERNAL");
    if (gmReport.scope !== "INTERNAL") throw new Error("Expected GM internal report");
    expect(gmReport.rows.find((row) => row.branch.id === branchAId)).toMatchObject({
      formulaTargetAmount: null,
      adjustmentBps: null,
      directorOverrideAmount: "1200",
      directorOverrideReason: "Giao KPI trực tiếp cho cơ sở A",
    });
    expect(gmReport.rows.find((row) => row.branch.id === branchBId)).toMatchObject({
      formulaTargetAmount: "1650",
      adjustmentBps: "0",
    });

    const serialized = JSON.stringify(managerReport);
    expect(serialized).not.toMatch(
      /companyTargetAmount|allocationDifferenceAmount|formulaTargetAmount|adjustmentBps|sourceActualAmount|actualOverrideAmount|directorOverride|previousTargetAmount|previousActualAmount/,
    );
  });

  it("keeps the plan on its published rule snapshot after a new rule version is published", async () => {
    const initialRuleVersionId = publishedPlan.ruleVersion.id;
    const cloned = await createBranchSalesKpiPolicyDraft(
      gm,
      {
        cloneFromVersionId: initialRuleVersionId,
        notes: "Rule năm 2027",
        reason: "Chuẩn bị rule KPI năm 2027",
      },
      metadata,
    );
    const futureConfiguration: BranchSalesKpiPolicyConfig = {
      ...cloned.configuration,
      gradeBands: cloned.configuration.gradeBands.map((band) =>
        band.code === "B+" ? { ...band, minCompletionBps: 10_500 } : band,
      ),
    };
    const updated = await updateBranchSalesKpiPolicyDraft(
      gm,
      cloned.id,
      {
        configuration: futureConfiguration,
        notes: "Rule năm 2027 đổi mốc B+",
        rowVersion: cloned.rowVersion,
        reason: "Đổi mốc B+ cho năm 2027",
      },
      metadata,
    );
    const future = await publishBranchSalesKpiPolicyVersion(
      gm,
      updated.id,
      {
        effectiveFrom: "2027-01-01",
        effectiveTo: null,
        rowVersion: updated.rowVersion,
        reason: "Publish rule KPI năm 2027",
      },
      metadata,
      new Date("2026-12-01T00:00:00.000Z"),
    );
    expect(future.id).not.toBe(initialRuleVersionId);

    const reloadedPlan = await getBranchSalesKpiPlan(gm, publishedPlan.id);
    expect(reloadedPlan.ruleVersion.id).toBe(initialRuleVersionId);
    const branchBAssignment = await getBranchSalesKpiAssignmentForm(gm, {
      month,
      branchId: branchBId,
    });
    expect(
      branchBAssignment.rows[0]?.gradeThresholds.find((threshold) => threshold.code === "B+")
        ?.minimumAmount,
    ).toBe("1650");

    await expect(
      prisma.ruleVersion.update({
        where: { id: initialRuleVersionId },
        data: { configuration: futureConfiguration },
      }),
    ).rejects.toThrow(/immutable/i);
  });

  it("closes results from attendance, hides override internals from TM, and protects closed rows", async () => {
    const report = await closeBranchSalesKpiPlan(
      gm,
      publishedPlan.id,
      {
        version: publishedPlan.version,
        actualOverrides: [
          {
            branchId: branchBId,
            amount: "1700",
            reason: "Đối soát doanh số thực tế cơ sở B",
          },
        ],
        reason: "Đóng kết quả KPI tháng 9",
      },
      metadata,
    );
    expect(report.scope).toBe("INTERNAL");
    if (report.scope !== "INTERNAL") throw new Error("Expected GM internal report");
    expect(report.rows.find((row) => row.branch.id === branchAId)).toMatchObject({
      sourceActualAmount: "800",
      actualOverrideAmount: null,
      finalActualAmount: "800",
      status: "CLOSED",
    });
    expect(report.rows.find((row) => row.branch.id === branchBId)).toMatchObject({
      sourceActualAmount: "1600",
      actualOverrideAmount: "1700",
      finalActualAmount: "1700",
      status: "CLOSED",
    });

    const managerBReport = await getBranchSalesKpiReport(managerB, { month });
    expect(managerBReport).toMatchObject({ scope: "BRANCH" });
    expect(managerBReport.rows.map((row) => row.branch.id)).toEqual([branchBId]);
    expect(managerBReport.rows[0]?.finalActualAmount).toBe("1700");
    expect(JSON.stringify(managerBReport)).not.toMatch(
      /sourceActualAmount|actualOverrideAmount|actualOverrideReason|formulaTargetAmount|adjustmentBps|companyTargetAmount|allocationDifferenceAmount/,
    );

    const closedResult = await prisma.branchSalesKpiResult.findFirstOrThrow({
      where: { companyId, branchId: branchBId, status: "CLOSED" },
    });
    await expect(
      prisma.branchSalesKpiResult.update({
        where: { id: closedResult.id },
        data: { finalActualAmount: 1n, version: { increment: 1 } },
      }),
    ).rejects.toThrow(/immutable/i);
    await expect(
      prisma.branchSalesKpiResult.delete({ where: { id: closedResult.id } }),
    ).rejects.toThrow(/hard-deleted/i);
  });

  it("keeps the closed actual snapshot after attendance changes and uses it for the next plan", async () => {
    attendanceA = await updateAttendance(
      gm,
      attendanceA.id,
      { version: attendanceA.version, revenueAmount: "9999" },
      metadata,
    );

    const historical = await getBranchSalesKpiReport(gm, { month });
    expect(historical.scope).toBe("INTERNAL");
    if (historical.scope !== "INTERNAL") throw new Error("Expected GM internal report");
    expect(historical.rows.find((row) => row.branch.id === branchAId)).toMatchObject({
      sourceActualAmount: "800",
      finalActualAmount: "800",
    });

    const october = await createBranchSalesKpiPlan(
      gm,
      { month: nextMonth, reason: "Khởi tạo kế hoạch tháng 10 từ snapshot tháng 9" },
      metadata,
    );
    expect(october.targets.find((target) => target.branch.id === branchAId)).toMatchObject({
      sourceType: "PREVIOUS_RESULT",
      previousTargetAmount: "1200",
      previousActualAmount: "800",
    });
  });

  it("creates an audited correction revision without mutating the closed source result", async () => {
    const branchATarget = await prisma.branchSalesKpiTarget.findFirstOrThrow({
      where: { companyId, planId: publishedPlan.id, branchId: branchAId },
      include: { results: { where: { status: "CLOSED" }, take: 1 } },
    });
    const source = branchATarget.results[0];
    if (!source) throw new Error("Expected a closed result for branch A");

    const correctedReport = await correctBranchSalesKpiResult(
      gm,
      publishedPlan.id,
      {
        targetId: branchATarget.id,
        previousResultId: source.id,
        previousResultVersion: source.version,
        finalActualAmount: "900",
        reason: "Điều chỉnh sau biên bản đối soát",
      },
      metadata,
    );
    expect(correctedReport.rows.find((row) => row.branch.id === branchAId)?.finalActualAmount).toBe(
      "900",
    );

    const revisions = await prisma.branchSalesKpiResult.findMany({
      where: { companyId, targetId: branchATarget.id },
      orderBy: { revision: "asc" },
    });
    expect(revisions).toHaveLength(2);
    expect(revisions[0]).toMatchObject({
      id: source.id,
      revision: 1,
      status: "SUPERSEDED",
      finalActualAmount: 800n,
    });
    expect(revisions[1]).toMatchObject({
      revision: 2,
      status: "CLOSED",
      sourceResultId: source.id,
      sourceActualAmount: 800n,
      actualOverrideAmount: 900n,
      finalActualAmount: 900n,
      correctionReason: "Điều chỉnh sau biên bản đối soát",
    });
    await expect(
      correctBranchSalesKpiResult(
        gm,
        publishedPlan.id,
        {
          targetId: branchATarget.id,
          previousResultId: source.id,
          previousResultVersion: source.version,
          finalActualAmount: "901",
          reason: "Yêu cầu stale không được ghi đè correction mới",
        },
        metadata,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await prisma.auditLog.count({
        where: {
          companyId,
          action: "branch_sales_kpi.result.correct",
          entityId: revisions[1]!.id,
        },
      }),
    ).toBe(1);
  });

  it("supersedes the old plan atomically so only one revision remains published", async () => {
    const revision = await createBranchSalesKpiPlan(
      gm,
      { month, reason: "Tạo revision kế hoạch sau rà soát" },
      metadata,
    );
    expect(revision).toMatchObject({
      revision: 2,
      status: "DRAFT",
      ruleVersion: publishedPlan.ruleVersion,
    });
    expect(revision.targets.find((target) => target.branch.id === branchAId)).toMatchObject({
      sourceType: "MANUAL_TARGET",
      previousTargetAmount: null,
      previousActualAmount: null,
      formulaTargetAmount: null,
      directorOverrideAmount: "1200",
      finalTargetAmount: "1200",
    });
    const republished = await publishBranchSalesKpiPlan(
      gm,
      revision.id,
      { version: revision.version, reason: "Publish revision kế hoạch tháng 9" },
      metadata,
      new Date("2026-09-20T00:00:00.000Z"),
    );
    expect(republished).toMatchObject({ revision: 2, status: "PUBLISHED" });
    expect(republished.targets.find((target) => target.branch.id === branchAId)).toMatchObject({
      sourceType: "MANUAL_TARGET",
      formulaTargetAmount: null,
      finalTargetAmount: "1200",
    });

    const plans = await prisma.branchSalesKpiPlan.findMany({
      where: { companyId, businessMonth: new Date("2026-09-01T00:00:00.000Z") },
      select: { id: true, revision: true, status: true, sourcePlanId: true },
      orderBy: { revision: "asc" },
    });
    expect(plans).toEqual([
      {
        id: publishedPlan.id,
        revision: 1,
        status: "SUPERSEDED",
        sourcePlanId: null,
      },
      {
        id: republished.id,
        revision: 2,
        status: "PUBLISHED",
        sourcePlanId: publishedPlan.id,
      },
    ]);
    expect(plans.filter((plan) => plan.status === "PUBLISHED")).toHaveLength(1);

    const carriedReport = await getBranchSalesKpiReport(gm, { month });
    expect(carriedReport.scope).toBe("INTERNAL");
    if (carriedReport.scope !== "INTERNAL") throw new Error("Expected GM internal report");
    expect(carriedReport.totals).toMatchObject({
      completeBranchCount: 2,
      totalBranchCount: 2,
    });
    expect(carriedReport.rows.find((row) => row.branch.id === branchAId)).toMatchObject({
      finalActualAmount: "900",
      status: "CLOSED",
    });
    expect(carriedReport.rows.find((row) => row.branch.id === branchBId)).toMatchObject({
      finalActualAmount: "1700",
      status: "CLOSED",
    });
    expect(
      await prisma.branchSalesKpiResult.count({
        where: {
          companyId,
          target: { planId: republished.id },
          status: "CLOSED",
        },
      }),
    ).toBe(2);

    const historicalTarget = await prisma.branchSalesKpiTarget.findFirstOrThrow({
      where: { companyId, planId: publishedPlan.id, branchId: branchAId },
      include: { results: { where: { status: "CLOSED" }, orderBy: { revision: "desc" }, take: 1 } },
    });
    await expect(
      correctBranchSalesKpiResult(
        gm,
        publishedPlan.id,
        {
          targetId: historicalTarget.id,
          previousResultId: historicalTarget.results[0]!.id,
          previousResultVersion: historicalTarget.results[0]!.version,
          finalActualAmount: "901",
          reason: "Không được sửa trực tiếp revision kế hoạch lịch sử",
        },
        metadata,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("serializes concurrent close requests so results are created exactly once", async () => {
    const octoberDraft = (await listBranchSalesKpiPlans(gm, { month: nextMonth })).find(
      (plan) => plan.status === "DRAFT",
    );
    if (!octoberDraft) throw new Error("Expected October draft");
    const octoberCompleted = await updateBranchSalesKpiPlan(
      gm,
      octoberDraft.id,
      completePlanInput(octoberDraft),
      metadata,
    );
    const octoberPublished = await publishBranchSalesKpiPlan(
      gm,
      octoberCompleted.id,
      {
        version: octoberCompleted.version,
        reason: "Phát hành kế hoạch tháng 10 để kiểm tra khóa đóng kỳ",
      },
      metadata,
    );
    const closeInput = {
      version: octoberPublished.version,
      actualOverrides: [],
      reason: "Đóng đồng thời kết quả tháng 10",
    };

    const attempts = await Promise.allSettled([
      closeBranchSalesKpiPlan(gm, octoberPublished.id, closeInput, metadata),
      closeBranchSalesKpiPlan(gm, octoberPublished.id, closeInput, metadata),
    ]);
    expect(attempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    const rejected = attempts.find((attempt) => attempt.status === "rejected");
    expect(rejected).toMatchObject({ status: "rejected", reason: { code: "CONFLICT" } });
    expect(
      await prisma.branchSalesKpiResult.count({
        where: { companyId, target: { planId: octoberPublished.id }, status: "CLOSED" },
      }),
    ).toBe(2);
  });

  it("does not mix revenue snapshots across months and preserves the source snapshot in a revision", async () => {
    await prisma.company.update({
      where: { id: companyId },
      data: { revenueScale: 1_000 },
    });
    const november = await createBranchSalesKpiPlan(
      gm,
      { month: "2026-11", reason: "Kiểm tra đổi scale doanh số giữa hai tháng" },
      metadata,
    );
    expect(november).toMatchObject({
      revenueUnit: "VND",
      revenueScale: 1_000,
      currentRevenueUnit: "VND",
      currentRevenueScale: 1_000,
    });
    expect(november.targets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceType: null,
          status: "MISSING_BASELINE",
          previousTargetAmount: null,
          previousActualAmount: null,
        }),
      ]),
    );

    const novemberCompleted = await updateBranchSalesKpiPlan(
      gm,
      november.id,
      completePlanInput(november),
      metadata,
    );
    const novemberPublished = await publishBranchSalesKpiPlan(
      gm,
      novemberCompleted.id,
      {
        version: novemberCompleted.version,
        reason: "Phát hành kế hoạch tháng 11 theo scale snapshot mới",
      },
      metadata,
    );
    await prisma.company.update({
      where: { id: companyId },
      data: { revenueScale: 1 },
    });
    const novemberRevision = await createBranchSalesKpiPlan(
      gm,
      { month: "2026-11", reason: "Tạo revision sau khi công ty đổi lại scale" },
      metadata,
    );
    expect(novemberRevision).toMatchObject({
      revenueUnit: "VND",
      revenueScale: 1_000,
      currentRevenueUnit: "VND",
      currentRevenueScale: 1,
    });
    expect(
      await prisma.branchSalesKpiPlan.findUniqueOrThrow({
        where: { id: novemberRevision.id },
        select: { sourcePlanId: true },
      }),
    ).toEqual({ sourcePlanId: novemberPublished.id });
    const novemberRepublished = await publishBranchSalesKpiPlan(
      gm,
      novemberRevision.id,
      {
        version: novemberRevision.version,
        reason: "Phát hành revision giữ nguyên snapshot tháng 11",
      },
      metadata,
    );
    expect(novemberRepublished).toMatchObject({ status: "PUBLISHED", revenueScale: 1_000 });
  });

  it("serializes source close against revision publish without losing a completed report", async () => {
    const december = await createBranchSalesKpiPlan(
      gm,
      { month: "2026-12", reason: "Khởi tạo tháng 12 để kiểm tra race lifecycle" },
      metadata,
    );
    const decemberCompleted = await updateBranchSalesKpiPlan(
      gm,
      december.id,
      completePlanInput(december),
      metadata,
    );
    const decemberPublished = await publishBranchSalesKpiPlan(
      gm,
      decemberCompleted.id,
      {
        version: decemberCompleted.version,
        reason: "Phát hành nguồn tháng 12 để kiểm tra race lifecycle",
      },
      metadata,
    );
    const decemberRevision = await createBranchSalesKpiPlan(
      gm,
      { month: "2026-12", reason: "Tạo revision tháng 12 trước khi đóng kỳ" },
      metadata,
    );

    const [closeAttempt, publishAttempt] = await Promise.allSettled([
      closeBranchSalesKpiPlan(
        gm,
        decemberPublished.id,
        {
          version: decemberPublished.version,
          actualOverrides: [],
          reason: "Đóng nguồn tháng 12 đồng thời với publish revision",
        },
        metadata,
      ),
      publishBranchSalesKpiPlan(
        gm,
        decemberRevision.id,
        {
          version: decemberRevision.version,
          reason: "Publish revision tháng 12 đồng thời với đóng nguồn",
        },
        metadata,
      ),
    ]);
    expect(publishAttempt.status).toBe("fulfilled");
    if (closeAttempt.status === "rejected") {
      expect(closeAttempt.reason).toMatchObject({ code: "CONFLICT" });
    }

    const currentReport = await getBranchSalesKpiReport(gm, { month: "2026-12" });
    expect(currentReport.scope).toBe("INTERNAL");
    if (currentReport.scope !== "INTERNAL") throw new Error("Expected GM internal report");
    expect(currentReport.totals.completeBranchCount).toBe(
      closeAttempt.status === "fulfilled" ? currentReport.totals.totalBranchCount : 0,
    );
    expect(currentReport.rows.every((row) => row.status === "CLOSED")).toBe(
      closeAttempt.status === "fulfilled",
    );
  });

  it("serializes result correction against revision publish without carrying a stale result", async () => {
    const january = await createBranchSalesKpiPlan(
      gm,
      { month: "2027-01", reason: "Khởi tạo tháng 1 để kiểm tra race correction" },
      metadata,
    );
    const januaryCompleted = await updateBranchSalesKpiPlan(
      gm,
      january.id,
      completePlanInput(january),
      metadata,
    );
    const januaryPublished = await publishBranchSalesKpiPlan(
      gm,
      januaryCompleted.id,
      {
        version: januaryCompleted.version,
        reason: "Phát hành nguồn tháng 1 để kiểm tra race correction",
      },
      metadata,
    );
    await closeBranchSalesKpiPlan(
      gm,
      januaryPublished.id,
      {
        version: januaryPublished.version,
        actualOverrides: [],
        reason: "Đóng nguồn tháng 1 trước khi correction",
      },
      metadata,
    );
    const januaryRevision = await createBranchSalesKpiPlan(
      gm,
      { month: "2027-01", reason: "Tạo revision tháng 1 sau khi đóng kỳ" },
      metadata,
    );
    const sourceTarget = await prisma.branchSalesKpiTarget.findFirstOrThrow({
      where: { companyId, planId: januaryPublished.id, branchId: branchAId },
      include: { results: { where: { status: "CLOSED" }, take: 1 } },
    });
    const sourceResult = sourceTarget.results[0];
    if (!sourceResult) throw new Error("Expected January source result");

    const [correctionAttempt, publishAttempt] = await Promise.allSettled([
      correctBranchSalesKpiResult(
        gm,
        januaryPublished.id,
        {
          targetId: sourceTarget.id,
          previousResultId: sourceResult.id,
          previousResultVersion: sourceResult.version,
          finalActualAmount: "123",
          reason: "Correction đồng thời với publish revision tháng 1",
        },
        metadata,
      ),
      publishBranchSalesKpiPlan(
        gm,
        januaryRevision.id,
        {
          version: januaryRevision.version,
          reason: "Publish revision tháng 1 đồng thời với correction",
        },
        metadata,
      ),
    ]);
    expect(publishAttempt.status).toBe("fulfilled");
    if (correctionAttempt.status === "rejected") {
      expect(correctionAttempt.reason).toMatchObject({ code: "CONFLICT" });
    }

    const currentReport = await getBranchSalesKpiReport(gm, { month: "2027-01" });
    expect(currentReport.scope).toBe("INTERNAL");
    if (currentReport.scope !== "INTERNAL") throw new Error("Expected GM internal report");
    expect(currentReport.rows.find((row) => row.branch.id === branchAId)).toMatchObject({
      finalActualAmount: correctionAttempt.status === "fulfilled" ? "123" : "0",
      status: "CLOSED",
    });
  });

  it("syncs a next-month draft, then replaces an automatic baseline with a direct manual target", async () => {
    const february = await createBranchSalesKpiPlan(
      gm,
      { month: "2027-02", reason: "Khởi tạo tháng 2 làm nguồn đồng bộ baseline" },
      metadata,
    );
    const februaryCompleted = await updateBranchSalesKpiPlan(
      gm,
      february.id,
      completePlanInput(february),
      metadata,
    );
    const februaryPublished = await publishBranchSalesKpiPlan(
      gm,
      februaryCompleted.id,
      {
        version: februaryCompleted.version,
        reason: "Phát hành tháng 2 trước khi tạo draft tháng 3",
      },
      metadata,
    );
    const marchBeforeClose = await createBranchSalesKpiPlan(
      gm,
      { month: "2027-03", reason: "Tạo draft tháng 3 trước khi tháng 2 đóng kỳ" },
      metadata,
    );
    expect(marchBeforeClose.targets.every((target) => target.status === "MISSING_BASELINE")).toBe(
      true,
    );
    const marchWithManualTarget = await updateBranchSalesKpiPlan(
      gm,
      marchBeforeClose.id,
      {
        version: marchBeforeClose.version,
        companyTargetAmount: "2800",
        reason: "Nhập trực tiếp KPI cơ sở B trước khi đồng bộ baseline",
        targets: marchBeforeClose.targets.map((target) => ({
          branchId: target.branch.id,
          responsibleManagerStaffId:
            target.branch.id === branchAId ? managerAStaffId : managerBStaffId,
          baselinePreviousTargetAmount: null,
          baselinePreviousActualAmount: null,
          baselineReason: null,
          directorOverrideAmount: target.branch.id === branchBId ? "1600" : null,
          directorOverrideReason:
            target.branch.id === branchBId ? "Giao KPI trực tiếp cho cơ sở B" : null,
        })),
      },
      metadata,
    );
    expect(
      marchWithManualTarget.targets.find((target) => target.branch.id === branchBId),
    ).toMatchObject({
      sourceType: "MANUAL_TARGET",
      formulaTargetAmount: null,
      finalTargetAmount: "1600",
    });

    await closeBranchSalesKpiPlan(
      gm,
      februaryPublished.id,
      {
        version: februaryPublished.version,
        actualOverrides: [],
        reason: "Đóng tháng 2 để cung cấp baseline chính thức",
      },
      metadata,
    );
    const syncAttempts = await Promise.allSettled([
      createBranchSalesKpiPlan(
        gm,
        { month: "2027-03", reason: "Đồng bộ baseline tháng 2 vào draft tháng 3 lần một" },
        metadata,
      ),
      createBranchSalesKpiPlan(
        gm,
        { month: "2027-03", reason: "Đồng bộ baseline tháng 2 vào draft tháng 3 lần hai" },
        metadata,
      ),
    ]);
    const synced = syncAttempts.find((attempt) => attempt.status === "fulfilled");
    const duplicate = syncAttempts.find((attempt) => attempt.status === "rejected");
    expect(synced?.status).toBe("fulfilled");
    expect(duplicate).toMatchObject({ status: "rejected", reason: { code: "CONFLICT" } });
    if (!synced || synced.status !== "fulfilled") throw new Error("Expected synced March draft");
    expect(synced.value.id).toBe(marchBeforeClose.id);
    expect(synced.value.targets.find((target) => target.branch.id === branchAId)?.sourceType).toBe(
      "PREVIOUS_RESULT",
    );
    expect(synced.value.targets.find((target) => target.branch.id === branchBId)).toMatchObject({
      sourceType: "MANUAL_TARGET",
      previousTargetAmount: null,
      previousActualAmount: null,
      formulaTargetAmount: null,
      directorOverrideAmount: "1600",
      finalTargetAmount: "1600",
    });
    const [marchTargets, februaryResults] = await Promise.all([
      prisma.branchSalesKpiTarget.findMany({
        where: { companyId, planId: synced.value.id },
        select: { id: true, branchId: true, baselineSourceResultId: true, version: true },
      }),
      prisma.branchSalesKpiResult.findMany({
        where: {
          companyId,
          status: "CLOSED",
          target: { planId: februaryPublished.id },
        },
        select: { id: true, branchId: true },
      }),
    ]);
    const resultByBranch = new Map(
      februaryResults.map((result) => [result.branchId, result.id] as const),
    );
    expect(
      marchTargets.find((target) => target.branchId === branchAId)?.baselineSourceResultId,
    ).toBe(resultByBranch.get(branchAId));
    expect(
      marchTargets.find((target) => target.branchId === branchBId)?.baselineSourceResultId,
    ).toBeNull();
    const marchBranchA = marchTargets.find((target) => target.branchId === branchAId);
    if (!marchBranchA) throw new Error("Expected March target for branch A");
    const branchBResultId = resultByBranch.get(branchBId);
    if (!branchBResultId) throw new Error("Expected February result for branch B");
    await expect(
      prisma.branchSalesKpiTarget.update({
        where: { id: marchBranchA.id },
        data: {
          baselineSourceResultId: branchBResultId,
          version: { increment: 1 },
        },
      }),
    ).rejects.toThrow(/baseline source/i);
    await expect(
      prisma.branchSalesKpiTarget.update({
        where: { id: marchBranchA.id },
        data: { id: randomUUID(), version: { increment: 1 } },
      }),
    ).rejects.toThrow(/identity/i);
    expect(
      await prisma.auditLog.count({
        where: {
          companyId,
          action: "branch_sales_kpi.target.sync_previous_result",
          entityId: { in: synced.value.targets.map((target) => target.id) },
        },
      }),
    ).toBe(1);

    const februaryTarget = await prisma.branchSalesKpiTarget.findFirstOrThrow({
      where: { companyId, planId: februaryPublished.id, branchId: branchAId },
      include: { results: { where: { status: "CLOSED" }, take: 1 } },
    });
    const corrected = await correctBranchSalesKpiResult(
      gm,
      februaryPublished.id,
      {
        targetId: februaryTarget.id,
        previousResultId: februaryTarget.results[0]!.id,
        previousResultVersion: februaryTarget.results[0]!.version,
        finalActualAmount: "456",
        reason: "Điều chỉnh kết quả tháng 2 sau lần đồng bộ đầu",
      },
      metadata,
    );
    await expect(
      prisma.branchSalesKpiPlan.update({
        where: { id: synced.value.id },
        data: {
          companyTargetAmount: 2_800n,
          status: "PUBLISHED",
          publishedByUserId: gm.userId,
          publishedAt: new Date("2027-03-20T00:00:00.000Z"),
          publishReason: "Raw writer không được publish baseline cũ",
          version: { increment: 1 },
        },
      }),
    ).rejects.toThrow(/current published result/i);
    const refreshed = await createBranchSalesKpiPlan(
      gm,
      { month: "2027-03", reason: "Đồng bộ lại correction tháng 2 vào draft tháng 3" },
      metadata,
    );
    expect(refreshed.targets.find((target) => target.branch.id === branchAId)).toMatchObject({
      sourceType: "PREVIOUS_RESULT",
      previousActualAmount: "456",
    });
    expect(refreshed.targets.find((target) => target.branch.id === branchBId)).toMatchObject({
      sourceType: "MANUAL_TARGET",
      directorOverrideAmount: "1600",
      finalTargetAmount: "1600",
    });
    if (corrected.scope !== "INTERNAL") throw new Error("Expected GM internal report");
    const correctedBranchA = corrected.rows.find((row) => row.branch.id === branchAId);
    const refreshedBranchA = await prisma.branchSalesKpiTarget.findFirstOrThrow({
      where: { companyId, planId: refreshed.id, branchId: branchAId },
      select: { id: true, baselineSourceResultId: true },
    });
    expect(refreshedBranchA.baselineSourceResultId).toBe(correctedBranchA?.resultId);

    const directManualPlan = await updateBranchSalesKpiPlan(
      gm,
      refreshed.id,
      {
        version: refreshed.version,
        companyTargetAmount: "3300",
        reason: "Thay baseline tự động bằng KPI nhập trực tiếp",
        targets: refreshed.targets.map((target) => ({
          branchId: target.branch.id,
          responsibleManagerStaffId:
            target.branch.id === branchAId ? managerAStaffId : managerBStaffId,
          baselinePreviousTargetAmount: null,
          baselinePreviousActualAmount: null,
          baselineReason: null,
          directorOverrideAmount: target.branch.id === branchAId ? "1700" : "1600",
          directorOverrideReason:
            target.branch.id === branchAId
              ? "Giao KPI trực tiếp thay cho baseline tháng 2"
              : "Giao KPI trực tiếp cho cơ sở B",
        })),
      },
      metadata,
    );
    expect(directManualPlan.targets.find((target) => target.branch.id === branchAId)).toMatchObject(
      {
        sourceType: "MANUAL_TARGET",
        previousTargetAmount: null,
        previousActualAmount: null,
        completionBps: null,
        growthBandCode: null,
        growthRateBps: null,
        formulaTargetAmount: null,
        directorOverrideAmount: "1700",
        directorOverrideReason: "Giao KPI trực tiếp thay cho baseline tháng 2",
        finalTargetAmount: "1700",
      },
    );

    const directManualTarget = await prisma.branchSalesKpiTarget.findFirstOrThrow({
      where: { companyId, planId: directManualPlan.id, branchId: branchAId },
      select: {
        inputSource: true,
        baselineSourceResultId: true,
        previousTargetAmount: true,
        previousActualAmount: true,
        completionBps: true,
        growthBandCode: true,
        growthRateBps: true,
        formulaTargetAmount: true,
        manualBaselineReason: true,
        manualBaselineByUserId: true,
        manualBaselineAt: true,
        directorOverrideAmount: true,
        directorOverrideReason: true,
        directorOverrideByUserId: true,
        directorOverrideAt: true,
        finalTargetAmount: true,
      },
    });
    expect(directManualTarget).toMatchObject({
      inputSource: "MANUAL_TARGET",
      baselineSourceResultId: null,
      previousTargetAmount: null,
      previousActualAmount: null,
      completionBps: null,
      growthBandCode: null,
      growthRateBps: null,
      formulaTargetAmount: null,
      manualBaselineReason: null,
      manualBaselineByUserId: null,
      manualBaselineAt: null,
      directorOverrideAmount: 1700n,
      directorOverrideReason: "Giao KPI trực tiếp thay cho baseline tháng 2",
      directorOverrideByUserId: gm.userId,
      finalTargetAmount: 1700n,
    });
    expect(directManualTarget.directorOverrideAt).toBeInstanceOf(Date);
    expect(
      await prisma.auditLog.findFirst({
        where: {
          companyId,
          branchId: branchAId,
          entityId: refreshedBranchA.id,
          action: "branch_sales_kpi.target.manual_target",
          reason: "Giao KPI trực tiếp thay cho baseline tháng 2",
        },
        orderBy: { occurredAt: "desc" },
      }),
    ).toMatchObject({
      before: { amount: null, reason: null },
      after: {
        amount: "1700",
        reason: "Giao KPI trực tiếp thay cho baseline tháng 2",
      },
    });

    const directManualPublished = await publishBranchSalesKpiPlan(
      gm,
      directManualPlan.id,
      {
        version: directManualPlan.version,
        reason: "Phát hành KPI tháng 3 sau khi chuyển sang nhập trực tiếp",
      },
      metadata,
    );
    expect(directManualPublished.status).toBe("PUBLISHED");
    const directManualReport = await getBranchSalesKpiReport(gm, { month: "2027-03" });
    if (directManualReport.scope !== "INTERNAL") throw new Error("Expected GM internal report");
    expect(directManualReport.rows.find((row) => row.branch.id === branchAId)).toMatchObject({
      finalTargetAmount: "1700",
      formulaTargetAmount: null,
      adjustmentBps: null,
      directorOverrideAmount: "1700",
      directorOverrideReason: "Giao KPI trực tiếp thay cho baseline tháng 2",
    });
  });

  it("serializes concurrent policy draft version allocation", async () => {
    const attempts = await Promise.all([
      createBranchSalesKpiPolicyDraft(
        gm,
        {
          cloneFromVersionId: publishedPlan.ruleVersion.id,
          notes: "Draft đồng thời A",
          reason: "Kiểm tra cấp version rule đồng thời A",
        },
        metadata,
      ),
      createBranchSalesKpiPolicyDraft(
        gm,
        {
          cloneFromVersionId: publishedPlan.ruleVersion.id,
          notes: "Draft đồng thời B",
          reason: "Kiểm tra cấp version rule đồng thời B",
        },
        metadata,
      ),
    ]);
    expect(new Set(attempts.map((attempt) => attempt.versionNo)).size).toBe(2);
    expect(Math.abs(attempts[0]!.versionNo - attempts[1]!.versionNo)).toBe(1);

    const publishAttempts = await Promise.allSettled(
      attempts.map((draft, index) =>
        publishBranchSalesKpiPolicyVersion(
          gm,
          draft.id,
          {
            effectiveFrom: "2025-01-01",
            effectiveTo: "2025-02-01",
            rowVersion: draft.rowVersion,
            reason: `Publish overlap đồng thời ${index + 1}`,
          },
          metadata,
        ),
      ),
    );
    expect(publishAttempts.filter((attempt) => attempt.status === "fulfilled")).toHaveLength(1);
    expect(publishAttempts.find((attempt) => attempt.status === "rejected")).toMatchObject({
      status: "rejected",
      reason: { code: "CONFLICT" },
    });

    const policy = await getBranchSalesKpiPolicy(gm);
    if (!policy.ruleSetId) throw new Error("Expected branch sales KPI policy set");
    await expect(
      prisma.ruleSet.update({
        where: { id: policy.ruleSetId },
        data: { managementMode: "SIMPLE_MUTABLE", version: { increment: 1 } },
      }),
    ).rejects.toThrow(/management mode/i);
  });

  it("serializes plan publish against policy retirement", async () => {
    await prisma.branchAssignment.create({
      data: {
        companyId,
        branchId: branchAId,
        staffId: liveAStaffId,
        assignmentType: "PRIMARY_MANAGER",
        effectiveFrom: new Date("2027-01-01T00:00:00.000Z"),
      },
    });
    const april = await createBranchSalesKpiPlan(
      gm,
      { month: "2027-04", reason: "Tạo tháng 4 để kiểm tra retire rule đồng thời" },
      metadata,
    );
    expect(april.targets.find((target) => target.branch.id === branchAId)).toMatchObject({
      responsibleManager: { id: managerAStaffId },
      managerCandidates: [expect.objectContaining({ id: managerAStaffId })],
    });
    expect(
      april.targets
        .find((target) => target.branch.id === branchAId)
        ?.managerCandidates.some((manager) => manager.id === liveAStaffId),
    ).toBe(false);
    const aprilCompleted = await updateBranchSalesKpiPlan(
      gm,
      april.id,
      completePlanInput(april),
      metadata,
    );
    const policy = await getBranchSalesKpiPolicy(gm);
    const effective = policy.versions.find(
      (version) => version.id === aprilCompleted.ruleVersion.id,
    );
    if (!effective) throw new Error("Expected the April effective policy version");

    const [publishAttempt, retireAttempt] = await Promise.allSettled([
      publishBranchSalesKpiPlan(
        gm,
        aprilCompleted.id,
        {
          version: aprilCompleted.version,
          reason: "Publish tháng 4 đồng thời retire rule",
        },
        metadata,
      ),
      retireBranchSalesKpiPolicyVersion(
        gm,
        effective.id,
        {
          effectiveTo: "2027-04-01",
          rowVersion: effective.rowVersion,
          reason: "Retire rule đồng thời publish tháng 4",
        },
        metadata,
      ),
    ]);

    expect(
      [publishAttempt, retireAttempt].filter((attempt) => attempt.status === "fulfilled"),
    ).toHaveLength(1);
    const reloaded = await getBranchSalesKpiPlan(gm, aprilCompleted.id);
    if (publishAttempt.status === "fulfilled") {
      expect(reloaded.status).toBe("PUBLISHED");
      expect(retireAttempt).toMatchObject({
        status: "rejected",
        reason: { code: "CONFLICT" },
      });
    } else {
      expect(reloaded.status).toBe("DRAFT");
      expect(retireAttempt.status).toBe("fulfilled");
      expect(publishAttempt.reason).toMatchObject({ code: "VALIDATION_ERROR" });
    }
  });

  it("keeps the snapshotted manager usable after the account, staff, and assignment are archived", async () => {
    const february = (await listBranchSalesKpiPlans(gm, { month: "2027-02" })).find(
      (plan) => plan.status === "PUBLISHED",
    );
    if (!february) throw new Error("Expected the current February plan");
    const archivedAt = new Date("2027-03-15T00:00:00.000Z");
    await prisma.$transaction([
      prisma.user.update({ where: { id: managerA.userId }, data: { active: false } }),
      prisma.staffMember.update({
        where: { id: managerAStaffId },
        data: { archivedAt },
      }),
      prisma.branchAssignment.updateMany({
        where: {
          companyId,
          branchId: branchAId,
          staffId: managerAStaffId,
          assignmentType: "PRIMARY_MANAGER",
        },
        data: { archivedAt },
      }),
    ]);

    const revision = await createBranchSalesKpiPlan(
      gm,
      { month: "2027-02", reason: "Revision giữ snapshot quản lý lịch sử" },
      metadata,
    );
    expect(
      revision.targets.find((target) => target.branch.id === branchAId)?.responsibleManager,
    ).toMatchObject({ id: managerAStaffId, fullName: "Quản lý cơ sở A" });
    expect(
      revision.targets.find((target) => target.branch.id === branchAId)?.managerCandidates,
    ).toEqual(expect.arrayContaining([expect.objectContaining({ id: managerAStaffId })]));
    const republished = await publishBranchSalesKpiPlan(
      gm,
      revision.id,
      { version: revision.version, reason: "Publish revision với quản lý snapshot" },
      metadata,
    );
    expect(republished.status).toBe("PUBLISHED");
    const assignment = await getBranchSalesKpiAssignmentForm(gm, {
      month: "2027-02",
      branchId: branchAId,
    });
    expect(assignment.rows[0]?.responsibleManager).toMatchObject({
      id: managerAStaffId,
      fullName: "Quản lý cơ sở A",
    });
  });
});
