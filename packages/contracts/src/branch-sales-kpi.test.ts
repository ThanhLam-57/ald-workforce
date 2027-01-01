import { describe, expect, it } from "vitest";

import {
  branchSalesKpiActualOverrideSchema,
  branchSalesKpiPlanUpdateSchema,
  branchSalesKpiPolicyConfigSchema,
  branchSalesKpiResultCorrectionSchema,
} from "./branch-sales-kpi.js";

const validPolicy = {
  kind: "BRANCH_SALES_KPI_POLICY",
  roundingMode: "CEILING",
  roundingUnit: 1,
  growthBands: [
    {
      code: "BASE",
      minCompletionBps: 0,
      behavior: "KEEP_PREVIOUS_TARGET",
      increaseBps: 0,
    },
    {
      code: "FROM_100",
      minCompletionBps: 10_000,
      behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
      increaseBps: 700,
    },
  ],
  gradeBands: [
    { code: "D", name: "D", minCompletionBps: 0, displayOrder: 0 },
    { code: "C", name: "C", minCompletionBps: 7_000, displayOrder: 1 },
    { code: "B-", name: "B-", minCompletionBps: 8_000, displayOrder: 2 },
    { code: "B", name: "B", minCompletionBps: 9_000, displayOrder: 3 },
    { code: "B+", name: "B+", minCompletionBps: 10_000, displayOrder: 4 },
    { code: "A-", name: "A-", minCompletionBps: 11_000, displayOrder: 5 },
    { code: "A", name: "A", minCompletionBps: 12_000, displayOrder: 6 },
    { code: "A+", name: "A+", minCompletionBps: 14_000, displayOrder: 7 },
  ],
} as const;

describe("branch sales KPI contracts", () => {
  it("accepts lower-bound policy bands and rejects duplicate thresholds", () => {
    expect(branchSalesKpiPolicyConfigSchema.safeParse(validPolicy).success).toBe(true);
    expect(
      branchSalesKpiPolicyConfigSchema.safeParse({
        ...validPolicy,
        growthBands: [
          validPolicy.growthBands[0],
          {
            code: "OVERLAP",
            minCompletionBps: 0,
            behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
            increaseBps: 700,
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("enforces the hard 100% growth-formula boundary", () => {
    expect(
      branchSalesKpiPolicyConfigSchema.safeParse({
        ...validPolicy,
        growthBands: [
          {
            code: "INVALID_UNDER_100",
            minCompletionBps: 0,
            behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
            increaseBps: 0,
          },
          validPolicy.growthBands[1],
        ],
      }).success,
    ).toBe(false);
    expect(
      branchSalesKpiPolicyConfigSchema.safeParse({
        ...validPolicy,
        growthBands: [
          validPolicy.growthBands[0],
          {
            code: "START_LATE",
            minCompletionBps: 12_000,
            behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
            increaseBps: 700,
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("requires the complete D through A+ grade scale", () => {
    expect(
      branchSalesKpiPolicyConfigSchema.safeParse({
        ...validPolicy,
        gradeBands: validPolicy.gradeBands.slice(0, -1),
      }).success,
    ).toBe(false);
  });

  it("locks grade codes and display order to the canonical scale", () => {
    expect(
      branchSalesKpiPolicyConfigSchema.safeParse({
        ...validPolicy,
        gradeBands: [
          { ...validPolicy.gradeBands[0], code: "C" },
          { ...validPolicy.gradeBands[1], code: "D" },
          ...validPolicy.gradeBands.slice(2),
        ],
      }).success,
    ).toBe(false);
    expect(
      branchSalesKpiPolicyConfigSchema.safeParse({
        ...validPolicy,
        gradeBands: validPolicy.gradeBands.map((band, index) => ({
          ...band,
          displayOrder: index === validPolicy.gradeBands.length - 1 ? 99 : band.displayOrder,
        })),
      }).success,
    ).toBe(false);
  });

  it("rejects invalid and out-of-range integer strings without throwing", () => {
    for (const companyTargetAmount of ["abc", "-1", "9223372036854775808"]) {
      expect(
        branchSalesKpiPlanUpdateSchema.safeParse({
          version: 1,
          companyTargetAmount,
          reason: "Kiểm tra giới hạn",
          targets: [
            {
              branchId: "11111111-1111-4111-8111-111111111111",
              responsibleManagerStaffId: null,
              baselinePreviousTargetAmount: null,
              baselinePreviousActualAmount: null,
              baselineReason: null,
              directorOverrideAmount: null,
              directorOverrideReason: null,
            },
          ],
        }).success,
      ).toBe(false);
    }
  });

  it("requires reasons for manual baseline and KPI override", () => {
    expect(
      branchSalesKpiPlanUpdateSchema.safeParse({
        version: 1,
        companyTargetAmount: "100",
        reason: "Lưu draft",
        targets: [
          {
            branchId: "11111111-1111-4111-8111-111111111111",
            responsibleManagerStaffId: null,
            baselinePreviousTargetAmount: "100",
            baselinePreviousActualAmount: "90",
            baselineReason: null,
            directorOverrideAmount: "120",
            directorOverrideReason: null,
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("accepts a direct manual target without baseline and still requires its reason", () => {
    const directManualTarget = {
      version: 1,
      companyTargetAmount: "120",
      reason: "Giao KPI trực tiếp",
      targets: [
        {
          branchId: "11111111-1111-4111-8111-111111111111",
          responsibleManagerStaffId: "22222222-2222-4222-8222-222222222222",
          baselinePreviousTargetAmount: null,
          baselinePreviousActualAmount: null,
          baselineReason: null,
          directorOverrideAmount: "120",
          directorOverrideReason: "Giao KPI muộn trong tháng",
        },
      ],
    };

    expect(branchSalesKpiPlanUpdateSchema.safeParse(directManualTarget).success).toBe(true);
    expect(
      branchSalesKpiPlanUpdateSchema.safeParse({
        ...directManualTarget,
        targets: [{ ...directManualTarget.targets[0], directorOverrideReason: null }],
      }).success,
    ).toBe(false);
  });

  it("rejects a baseline reason when both baseline amounts are empty", () => {
    expect(
      branchSalesKpiPlanUpdateSchema.safeParse({
        version: 1,
        companyTargetAmount: "100",
        reason: "Lưu draft",
        targets: [
          {
            branchId: "11111111-1111-4111-8111-111111111111",
            responsibleManagerStaffId: null,
            baselinePreviousTargetAmount: null,
            baselinePreviousActualAmount: null,
            baselineReason: "Không có số liệu baseline",
            directorOverrideAmount: null,
            directorOverrideReason: null,
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("allows actual zero but requires a reason when it is an override", () => {
    expect(
      branchSalesKpiActualOverrideSchema.safeParse({
        branchId: "11111111-1111-4111-8111-111111111111",
        amount: "0",
        reason: "Không phát sinh doanh số",
      }).success,
    ).toBe(true);
    expect(
      branchSalesKpiActualOverrideSchema.safeParse({
        branchId: "11111111-1111-4111-8111-111111111111",
        amount: "0",
        reason: null,
      }).success,
    ).toBe(false);
  });

  it("requires the exact current result identity for a correction", () => {
    const input = {
      targetId: "11111111-1111-4111-8111-111111111111",
      previousResultId: "22222222-2222-4222-8222-222222222222",
      previousResultVersion: 1,
      finalActualAmount: "0",
      reason: "Đối soát lại kết quả",
    };
    expect(branchSalesKpiResultCorrectionSchema.safeParse(input).success).toBe(true);
    expect(
      branchSalesKpiResultCorrectionSchema.safeParse({
        targetId: input.targetId,
        previousResultVersion: input.previousResultVersion,
        finalActualAmount: input.finalActualAmount,
        reason: input.reason,
      }).success,
    ).toBe(false);
  });
});
