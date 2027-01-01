import { describe, expect, it } from "vitest";

import {
  applyBranchSalesKpiOverride,
  BranchSalesKpiValidationError,
  buildBranchSalesKpiGradeThresholds,
  calculateBranchSalesKpiTarget,
  calculateCompletionBasisPoints,
  ceilMultiplyByBasisPoints,
  classifyBranchSalesKpiGrade,
  DEFAULT_BRANCH_SALES_KPI_POLICY,
  meetsCompletionThreshold,
  POSTGRESQL_BIGINT_MAX,
  selectBranchSalesKpiGrowthBand,
  validateBranchSalesKpiGradeBands,
  validateBranchSalesKpiGrowthBands,
  validateBranchSalesKpiPolicy,
  type BranchSalesKpiGradeBand,
  type BranchSalesKpiGrowthBand,
} from "./branch-sales-kpi.js";

const growthBands = DEFAULT_BRANCH_SALES_KPI_POLICY.growthBands;
const gradeBands = DEFAULT_BRANCH_SALES_KPI_POLICY.gradeBands;

describe("KPI doanh số cơ sở", () => {
  it("chấp nhận policy mặc định bao phủ mọi tỷ lệ không âm", () => {
    expect(() => validateBranchSalesKpiPolicy(DEFAULT_BRANCH_SALES_KPI_POLICY)).not.toThrow();
  });

  it.each([
    [9_999n, "UNDER_100", 0],
    [10_000n, "FROM_100", 700],
    [10_001n, "FROM_100", 700],
    [11_999n, "FROM_100", 700],
    [12_000n, "FROM_120", 1_000],
    [12_001n, "FROM_120", 1_000],
    [14_999n, "FROM_120", 1_000],
    [15_000n, "FROM_150", 1_500],
    [15_001n, "FROM_150", 1_500],
    [19_999n, "FROM_150", 1_500],
    [20_000n, "FROM_200", 5_800],
    [20_001n, "FROM_200", 5_800],
  ] as const)(
    "chọn growth band chính xác tại actual %s trên target 10000",
    (actualAmount, expectedCode, expectedRateBps) => {
      expect(selectBranchSalesKpiGrowthBand(actualAmount, 10_000n, growthBands)).toMatchObject({
        code: expectedCode,
        increaseBps: expectedRateBps,
      });
    },
  );

  it.each([
    ["Xuân Thủy", 2_019_551n, 1_563_834n, "UNDER_100", 2_019_551n],
    ["Hoàng Mai", 1_859_306n, 1_970_185n, "FROM_100", 2_100_337n],
    ["Cầu Diễn", 873_791n, 1_544_828n, "FROM_150", 1_675_897n],
    ["Hà Đông", 93_811n, 316_069n, "FROM_200", 370_480n],
  ] as const)(
    "khớp mẫu tháng 9 trong workbook cho %s",
    (_branch, previousTargetAmount, previousActualAmount, growthBandCode, expectedTarget) => {
      expect(
        calculateBranchSalesKpiTarget({
          previousTargetAmount,
          previousActualAmount,
          growthBands,
        }),
      ).toMatchObject({
        growthBandCode,
        formulaTargetAmount: expectedTarget,
        finalTargetAmount: expectedTarget,
      });
    },
  );

  it("giữ KPI cũ khi actual bằng 0", () => {
    expect(
      calculateBranchSalesKpiTarget({
        previousTargetAmount: 123_456n,
        previousActualAmount: 0n,
        growthBands,
      }),
    ).toMatchObject({
      growthBandCode: "UNDER_100",
      formulaTargetAmount: 123_456n,
    });
    expect(classifyBranchSalesKpiGrade(0n, 123_456n, gradeBands).code).toBe("D");
  });

  it("làm tròn lên đúng 1 đơn vị mà không dùng số thực", () => {
    expect(ceilMultiplyByBasisPoints(93_811n, 5_800)).toBe(54_411n);
    expect(ceilMultiplyByBasisPoints(10_000n, 700)).toBe(700n);
    expect(ceilMultiplyByBasisPoints(1n, 7_000)).toBe(1n);
    expect(ceilMultiplyByBasisPoints(0n, 5_800)).toBe(0n);
  });

  it.each([
    [6_999n, "D"],
    [7_000n, "C"],
    [7_001n, "C"],
    [7_999n, "C"],
    [8_000n, "B-"],
    [8_001n, "B-"],
    [8_999n, "B-"],
    [9_000n, "B"],
    [9_001n, "B"],
    [9_999n, "B"],
    [10_000n, "B+"],
    [10_001n, "B+"],
    [10_999n, "B+"],
    [11_000n, "A-"],
    [11_001n, "A-"],
    [11_999n, "A-"],
    [12_000n, "A"],
    [12_001n, "A"],
    [13_999n, "A"],
    [14_000n, "A+"],
    [14_001n, "A+"],
    [14_999n, "A+"],
    [15_000n, "A+"],
    [15_001n, "A+"],
    [19_999n, "A+"],
    [20_000n, "A+"],
    [20_001n, "A+"],
  ] as const)("xếp loại raw ratio cho actual %s trên target 10000", (actualAmount, grade) => {
    expect(classifyBranchSalesKpiGrade(actualAmount, 10_000n, gradeBands).code).toBe(grade);
  });

  it("không xếp loại theo phần trăm hiển thị đã làm tròn", () => {
    expect(classifyBranchSalesKpiGrade(69_999n, 100_000n, gradeBands).code).toBe("D");
    expect(meetsCompletionThreshold(69_999n, 100_000n, 7_000)).toBe(false);
    expect(calculateCompletionBasisPoints(69_999n, 100_000n)).toBe(6_999n);
  });

  it("tính các mốc phiếu giao bằng phép làm tròn lên", () => {
    const thresholds = buildBranchSalesKpiGradeThresholds(1_891_000n, gradeBands);
    expect(thresholds).toEqual([
      { code: "D", minCompletionBps: 0, minimumActualAmount: 0n },
      { code: "C", minCompletionBps: 7_000, minimumActualAmount: 1_323_700n },
      { code: "B-", minCompletionBps: 8_000, minimumActualAmount: 1_512_800n },
      { code: "B", minCompletionBps: 9_000, minimumActualAmount: 1_701_900n },
      { code: "B+", minCompletionBps: 10_000, minimumActualAmount: 1_891_000n },
      { code: "A-", minCompletionBps: 11_000, minimumActualAmount: 2_080_100n },
      { code: "A", minCompletionBps: 12_000, minimumActualAmount: 2_269_200n },
      { code: "A+", minCompletionBps: 14_000, minimumActualAmount: 2_647_400n },
    ]);
  });

  it("ưu tiên override hợp lệ và từ chối override không dương", () => {
    expect(applyBranchSalesKpiOverride(100n, null)).toBe(100n);
    expect(applyBranchSalesKpiOverride(100n, undefined)).toBe(100n);
    expect(applyBranchSalesKpiOverride(100n, 125n)).toBe(125n);
    expect(() => applyBranchSalesKpiOverride(100n, 0n)).toThrow(BranchSalesKpiValidationError);
    expect(() => applyBranchSalesKpiOverride(100n, -1n)).toThrow(BranchSalesKpiValidationError);
  });

  it("từ chối target không dương và actual âm", () => {
    expect(() =>
      calculateBranchSalesKpiTarget({
        previousTargetAmount: 0n,
        previousActualAmount: 0n,
        growthBands,
      }),
    ).toThrow(BranchSalesKpiValidationError);
    expect(() => classifyBranchSalesKpiGrade(0n, 0n, gradeBands)).toThrow(
      BranchSalesKpiValidationError,
    );
    expect(() => classifyBranchSalesKpiGrade(-1n, 100n, gradeBands)).toThrow(
      BranchSalesKpiValidationError,
    );
  });

  it("so sánh chính xác gần giới hạn PostgreSQL BIGINT", () => {
    expect(
      calculateBranchSalesKpiTarget({
        previousTargetAmount: POSTGRESQL_BIGINT_MAX,
        previousActualAmount: POSTGRESQL_BIGINT_MAX - 1n,
        growthBands,
      }).formulaTargetAmount,
    ).toBe(POSTGRESQL_BIGINT_MAX);
    expect(meetsCompletionThreshold(POSTGRESQL_BIGINT_MAX, POSTGRESQL_BIGINT_MAX, 10_000)).toBe(
      true,
    );
    expect(ceilMultiplyByBasisPoints(POSTGRESQL_BIGINT_MAX, 14_000)).toBe(
      12_912_720_851_596_686_130n,
    );
    expect(() =>
      calculateBranchSalesKpiTarget({
        previousTargetAmount: POSTGRESQL_BIGINT_MAX,
        previousActualAmount: POSTGRESQL_BIGINT_MAX,
        growthBands,
      }),
    ).toThrow(/vượt giới hạn PostgreSQL BIGINT/);
    expect(() => calculateCompletionBasisPoints(POSTGRESQL_BIGINT_MAX, 1n)).toThrow(
      /vượt giới hạn PostgreSQL BIGINT/,
    );
  });

  it.each([
    ["rỗng", [] as const],
    [
      "có gap trước bậc đầu",
      [
        {
          code: "START_LATE",
          minCompletionBps: 1,
          behavior: "KEEP_PREVIOUS_TARGET",
          increaseBps: 0,
        },
      ] as const,
    ],
    [
      "overlap do trùng ngưỡng",
      [
        {
          code: "FIRST",
          minCompletionBps: 0,
          behavior: "KEEP_PREVIOUS_TARGET",
          increaseBps: 0,
        },
        {
          code: "SECOND",
          minCompletionBps: 0,
          behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
          increaseBps: 100,
        },
      ] as const,
    ],
    [
      "sai thứ tự",
      [
        {
          code: "FIRST",
          minCompletionBps: 0,
          behavior: "KEEP_PREVIOUS_TARGET",
          increaseBps: 0,
        },
        {
          code: "HIGH",
          minCompletionBps: 10_000,
          behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
          increaseBps: 100,
        },
        {
          code: "LOWER_AGAIN",
          minCompletionBps: 9_000,
          behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
          increaseBps: 100,
        },
      ] as const,
    ],
    [
      "mức tăng âm",
      [
        {
          code: "NEGATIVE",
          minCompletionBps: 0,
          behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
          increaseBps: -1,
        },
      ] as const,
    ],
    [
      "trùng mã",
      [
        {
          code: "SAME",
          minCompletionBps: 0,
          behavior: "KEEP_PREVIOUS_TARGET",
          increaseBps: 0,
        },
        {
          code: "SAME",
          minCompletionBps: 10_000,
          behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
          increaseBps: 700,
        },
      ] as const,
    ],
  ])("từ chối growth bands %s", (_label, bands) => {
    expect(() => validateBranchSalesKpiGrowthBands(bands)).toThrow(BranchSalesKpiValidationError);
  });

  it.each([
    ["rỗng", [] as const],
    ["có gap đầu", [{ code: "C", minCompletionBps: 7_000 }] as const],
    [
      "overlap do trùng ngưỡng",
      [
        { code: "D", minCompletionBps: 0 },
        { code: "C", minCompletionBps: 0 },
      ] as const,
    ],
    [
      "sai thứ tự",
      [
        { code: "D", minCompletionBps: 0 },
        { code: "B", minCompletionBps: 9_000 },
        { code: "C", minCompletionBps: 7_000 },
      ] as const,
    ],
    [
      "trùng mã",
      [
        { code: "D", minCompletionBps: 0 },
        { code: "D", minCompletionBps: 7_000 },
      ] as const,
    ],
  ] satisfies readonly (readonly [string, readonly BranchSalesKpiGradeBand[]])[])(
    "từ chối grade bands %s",
    (_label, bands) => {
      expect(() => validateBranchSalesKpiGradeBands(bands)).toThrow(BranchSalesKpiValidationError);
    },
  );

  it("từ chối KEEP_PREVIOUS_TARGET có mức tăng khác 0", () => {
    const invalid = [
      {
        code: "INVALID_KEEP",
        minCompletionBps: 0,
        behavior: "KEEP_PREVIOUS_TARGET",
        increaseBps: 1,
      },
    ] satisfies readonly BranchSalesKpiGrowthBand[];
    expect(() => validateBranchSalesKpiGrowthBands(invalid)).toThrow(BranchSalesKpiValidationError);
  });

  it("không cho policy thay đổi nguyên tắc giữ KPI dưới 100%", () => {
    const invalidUnder100 = [
      {
        code: "INVALID_UNDER_100",
        minCompletionBps: 0,
        behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
        increaseBps: 0,
      },
      {
        code: "FROM_100",
        minCompletionBps: 10_000,
        behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
        increaseBps: 700,
      },
    ] satisfies readonly BranchSalesKpiGrowthBand[];
    const missingExactBoundary = [
      {
        code: "UNDER_120",
        minCompletionBps: 0,
        behavior: "KEEP_PREVIOUS_TARGET",
        increaseBps: 0,
      },
      {
        code: "FROM_120",
        minCompletionBps: 12_000,
        behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
        increaseBps: 1_000,
      },
    ] satisfies readonly BranchSalesKpiGrowthBand[];
    const invalidAbove100 = [
      {
        code: "UNDER_100",
        minCompletionBps: 0,
        behavior: "KEEP_PREVIOUS_TARGET",
        increaseBps: 0,
      },
      {
        code: "INVALID_FROM_100",
        minCompletionBps: 10_000,
        behavior: "KEEP_PREVIOUS_TARGET",
        increaseBps: 0,
      },
    ] satisfies readonly BranchSalesKpiGrowthBand[];

    expect(() => validateBranchSalesKpiGrowthBands(invalidUnder100)).toThrow(
      /dưới 100% phải giữ nguyên/,
    );
    expect(() => validateBranchSalesKpiGrowthBands(missingExactBoundary)).toThrow(
      /ranh giới chính xác tại 100%/,
    );
    expect(() => validateBranchSalesKpiGrowthBands(invalidAbove100)).toThrow(/Từ 100% trở lên/);
  });

  it("bắt buộc đủ thang xếp loại D đến A+", () => {
    expect(() => validateBranchSalesKpiGradeBands(gradeBands.slice(0, -1))).toThrow(
      /đủ và chỉ gồm D, C, B-, B, B\+, A-, A, A\+/,
    );
  });

  it("khóa mã và displayOrder theo đúng thứ tự ngữ nghĩa của thang xếp loại", () => {
    const swappedCodes = gradeBands.map((band, index) => ({
      ...band,
      code: index === 0 ? "C" : index === 1 ? "D" : band.code,
    }));
    const wrongDisplayOrder = gradeBands.map((band, index) => ({
      ...band,
      displayOrder: index === gradeBands.length - 1 ? 99 : band.displayOrder,
    }));

    expect(() => validateBranchSalesKpiGradeBands(swappedCodes)).toThrow(/đúng thứ tự/);
    expect(() => validateBranchSalesKpiGradeBands(wrongDisplayOrder)).toThrow(/displayOrder/);
  });
});
