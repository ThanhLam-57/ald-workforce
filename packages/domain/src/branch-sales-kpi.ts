const BASIS_POINTS_DENOMINATOR = 10_000n;

export const BRANCH_SALES_KPI_BASIS_POINTS = BASIS_POINTS_DENOMINATOR;
export const POSTGRESQL_BIGINT_MAX = 9_223_372_036_854_775_807n;

export class BranchSalesKpiValidationError extends Error {
  public readonly code = "VALIDATION_ERROR" as const;

  public constructor(message: string) {
    super(message);
    this.name = "BranchSalesKpiValidationError";
  }
}

export type BranchSalesKpiGrowthBehavior =
  | "KEEP_PREVIOUS_TARGET"
  | "ACTUAL_PLUS_PREVIOUS_TARGET_RATE";

export type BranchSalesKpiGrowthBand = Readonly<{
  code: string;
  minCompletionBps: number;
  behavior: BranchSalesKpiGrowthBehavior;
  increaseBps: number;
}>;

export type BranchSalesKpiGradeBand = Readonly<{
  code: string;
  name?: string;
  minCompletionBps: number;
  displayOrder?: number;
}>;

export type BranchSalesKpiPolicy = Readonly<{
  growthBands: readonly BranchSalesKpiGrowthBand[];
  gradeBands: readonly BranchSalesKpiGradeBand[];
}>;

export const BRANCH_SALES_KPI_REQUIRED_GRADE_CODES = [
  "D",
  "C",
  "B-",
  "B",
  "B+",
  "A-",
  "A",
  "A+",
] as const;

export const DEFAULT_BRANCH_SALES_KPI_POLICY = {
  growthBands: [
    {
      code: "UNDER_100",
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
    {
      code: "FROM_120",
      minCompletionBps: 12_000,
      behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
      increaseBps: 1_000,
    },
    {
      code: "FROM_150",
      minCompletionBps: 15_000,
      behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
      increaseBps: 1_500,
    },
    {
      code: "FROM_200",
      minCompletionBps: 20_000,
      behavior: "ACTUAL_PLUS_PREVIOUS_TARGET_RATE",
      increaseBps: 5_800,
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
} as const satisfies BranchSalesKpiPolicy;

type CompletionBand = Readonly<{
  code: string;
  minCompletionBps: number;
}>;

function validationError(message: string): never {
  throw new BranchSalesKpiValidationError(message);
}

function assertBasisPoints(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    validationError(`${label} phải là số nguyên basis point không âm.`);
  }
}

function assertStoredAmount(value: bigint, label: string, allowZero: boolean): void {
  if (value < 0n || (!allowZero && value === 0n)) {
    validationError(`${label} ${allowZero ? "không được âm" : "phải lớn hơn 0"}.`);
  }
  if (value > POSTGRESQL_BIGINT_MAX) {
    validationError(`${label} vượt giới hạn PostgreSQL BIGINT.`);
  }
}

/**
 * Lower-bound-only bands form half-open ranges [min, nextMin). Requiring the
 * first bound to be zero and every following bound to increase strictly makes
 * gaps and overlaps unrepresentable for every non-negative completion ratio.
 */
function validateCompletionBands(bands: readonly CompletionBand[], label: string): void {
  if (bands.length === 0) {
    validationError(`${label} phải có ít nhất một bậc.`);
  }

  const codes = new Set<string>();
  let previousMinimum: number | null = null;

  bands.forEach((band, index) => {
    if (band.code.trim().length === 0) {
      validationError(`${label} có mã bậc trống.`);
    }
    if (codes.has(band.code)) {
      validationError(`${label} có mã bậc ${band.code} bị trùng.`);
    }
    codes.add(band.code);
    assertBasisPoints(band.minCompletionBps, `Ngưỡng của bậc ${band.code}`);

    if (index === 0 && band.minCompletionBps !== 0) {
      validationError(`${label} có khoảng trống trước bậc đầu tiên; ngưỡng đầu phải bằng 0.`);
    }
    if (previousMinimum !== null && band.minCompletionBps === previousMinimum) {
      validationError(`${label} có các bậc overlap tại ${band.minCompletionBps} bps.`);
    }
    if (previousMinimum !== null && band.minCompletionBps < previousMinimum) {
      validationError(`${label} phải được sắp theo ngưỡng tăng dần.`);
    }
    previousMinimum = band.minCompletionBps;
  });
}

export function validateBranchSalesKpiGrowthBands(
  bands: readonly BranchSalesKpiGrowthBand[],
): void {
  validateCompletionBands(bands, "Cấu hình tăng KPI");

  for (const band of bands) {
    assertBasisPoints(band.increaseBps, `Mức tăng của bậc ${band.code}`);
    if (
      band.behavior !== "KEEP_PREVIOUS_TARGET" &&
      band.behavior !== "ACTUAL_PLUS_PREVIOUS_TARGET_RATE"
    ) {
      validationError(`Cách tính của bậc ${band.code} không hợp lệ.`);
    }
    if (band.behavior === "KEEP_PREVIOUS_TARGET" && band.increaseBps !== 0) {
      validationError(`Bậc ${band.code} giữ KPI cũ nên mức tăng phải bằng 0.`);
    }
    if (
      band.minCompletionBps < 10_000 &&
      (band.behavior !== "KEEP_PREVIOUS_TARGET" || band.increaseBps !== 0)
    ) {
      validationError("Mọi tỷ lệ dưới 100% phải giữ nguyên KPI kỳ trước.");
    }
    if (band.minCompletionBps >= 10_000 && band.behavior !== "ACTUAL_PLUS_PREVIOUS_TARGET_RATE") {
      validationError("Từ 100% trở lên phải dùng công thức actual cộng tỷ lệ KPI kỳ trước.");
    }
  }

  if (!bands.some((band) => band.minCompletionBps === 10_000)) {
    validationError("Cấu hình tăng KPI phải có ranh giới chính xác tại 100%.");
  }
}

export function validateBranchSalesKpiGradeBands(bands: readonly BranchSalesKpiGradeBand[]): void {
  validateCompletionBands(bands, "Cấu hình xếp loại KPI");
  if (bands.length !== BRANCH_SALES_KPI_REQUIRED_GRADE_CODES.length) {
    validationError("Thang xếp loại phải có đủ và chỉ gồm D, C, B-, B, B+, A-, A, A+.");
  }
  bands.forEach((band, index) => {
    if (band.code !== BRANCH_SALES_KPI_REQUIRED_GRADE_CODES[index]) {
      validationError("Thang xếp loại phải theo đúng thứ tự D, C, B-, B, B+, A-, A, A+.");
    }
    if (band.displayOrder !== undefined && band.displayOrder !== index) {
      validationError(`displayOrder của xếp loại ${band.code} phải khớp vị trí chuẩn.`);
    }
  });
}

export function validateBranchSalesKpiPolicy(policy: BranchSalesKpiPolicy): void {
  validateBranchSalesKpiGrowthBands(policy.growthBands);
  validateBranchSalesKpiGradeBands(policy.gradeBands);
}

export function ceilMultiplyByBasisPoints(amount: bigint, basisPoints: number): bigint {
  assertStoredAmount(amount, "Giá trị tính tỷ lệ", true);
  assertBasisPoints(basisPoints, "Tỷ lệ");

  const numerator = amount * BigInt(basisPoints);
  const quotient = numerator / BASIS_POINTS_DENOMINATOR;
  return numerator % BASIS_POINTS_DENOMINATOR === 0n ? quotient : quotient + 1n;
}

export function meetsCompletionThreshold(
  actualAmount: bigint,
  targetAmount: bigint,
  thresholdBps: number,
): boolean {
  assertStoredAmount(actualAmount, "Doanh số thực đạt", true);
  assertStoredAmount(targetAmount, "KPI", false);
  assertBasisPoints(thresholdBps, "Ngưỡng hoàn thành");

  return actualAmount * BASIS_POINTS_DENOMINATOR >= targetAmount * BigInt(thresholdBps);
}

/**
 * Returns the completed ratio truncated to one basis point for persistence or
 * display. Rule and grade selection must still use meetsCompletionThreshold so
 * a rounded/truncated display value never changes a boundary decision.
 */
export function calculateCompletionBasisPoints(actualAmount: bigint, targetAmount: bigint): bigint {
  assertStoredAmount(actualAmount, "Doanh số thực đạt", true);
  assertStoredAmount(targetAmount, "KPI", false);
  const completionBps = (actualAmount * BASIS_POINTS_DENOMINATOR) / targetAmount;
  assertStoredAmount(completionBps, "Tỷ lệ hoàn thành", true);
  return completionBps;
}

function selectCompletionBand<T extends CompletionBand>(
  actualAmount: bigint,
  targetAmount: bigint,
  bands: readonly T[],
): T {
  for (let index = bands.length - 1; index >= 0; index -= 1) {
    const band = bands[index]!;
    if (meetsCompletionThreshold(actualAmount, targetAmount, band.minCompletionBps)) {
      return band;
    }
  }

  // Validation requires a zero-threshold first band, so all non-negative
  // actual amounts must have matched before reaching this branch.
  return validationError("Không tìm thấy bậc KPI cho tỷ lệ hoàn thành.");
}

export function selectBranchSalesKpiGrowthBand(
  previousActualAmount: bigint,
  previousTargetAmount: bigint,
  bands: readonly BranchSalesKpiGrowthBand[],
): BranchSalesKpiGrowthBand {
  validateBranchSalesKpiGrowthBands(bands);
  return selectCompletionBand(previousActualAmount, previousTargetAmount, bands);
}

export type CalculateBranchSalesKpiTargetInput = Readonly<{
  previousTargetAmount: bigint;
  previousActualAmount: bigint;
  growthBands: readonly BranchSalesKpiGrowthBand[];
  directorOverrideAmount?: bigint | null;
}>;

export type BranchSalesKpiTargetCalculation = Readonly<{
  completionBps: bigint;
  growthBandCode: string;
  growthRateBps: number;
  formulaTargetAmount: bigint;
  finalTargetAmount: bigint;
}>;

export function applyBranchSalesKpiOverride(
  formulaTargetAmount: bigint,
  directorOverrideAmount: bigint | null | undefined,
): bigint {
  assertStoredAmount(formulaTargetAmount, "KPI công thức", false);
  if (directorOverrideAmount === null || directorOverrideAmount === undefined) {
    return formulaTargetAmount;
  }
  assertStoredAmount(directorOverrideAmount, "KPI giám đốc điều chỉnh", false);
  return directorOverrideAmount;
}

export function calculateBranchSalesKpiTarget(
  input: CalculateBranchSalesKpiTargetInput,
): BranchSalesKpiTargetCalculation {
  assertStoredAmount(input.previousTargetAmount, "KPI kỳ trước", false);
  assertStoredAmount(input.previousActualAmount, "Doanh số thực đạt kỳ trước", true);

  const band = selectBranchSalesKpiGrowthBand(
    input.previousActualAmount,
    input.previousTargetAmount,
    input.growthBands,
  );
  const formulaTargetAmount =
    band.behavior === "KEEP_PREVIOUS_TARGET"
      ? input.previousTargetAmount
      : input.previousActualAmount +
        ceilMultiplyByBasisPoints(input.previousTargetAmount, band.increaseBps);
  assertStoredAmount(formulaTargetAmount, "KPI công thức", false);

  return {
    completionBps: calculateCompletionBasisPoints(
      input.previousActualAmount,
      input.previousTargetAmount,
    ),
    growthBandCode: band.code,
    growthRateBps: band.increaseBps,
    formulaTargetAmount,
    finalTargetAmount: applyBranchSalesKpiOverride(
      formulaTargetAmount,
      input.directorOverrideAmount,
    ),
  };
}

export function classifyBranchSalesKpiGrade(
  actualAmount: bigint,
  targetAmount: bigint,
  bands: readonly BranchSalesKpiGradeBand[],
): BranchSalesKpiGradeBand {
  validateBranchSalesKpiGradeBands(bands);
  return selectCompletionBand(actualAmount, targetAmount, bands);
}

export type BranchSalesKpiGradeThreshold = Readonly<{
  code: string;
  minCompletionBps: number;
  minimumActualAmount: bigint;
}>;

export function buildBranchSalesKpiGradeThresholds(
  targetAmount: bigint,
  bands: readonly BranchSalesKpiGradeBand[],
): readonly BranchSalesKpiGradeThreshold[] {
  assertStoredAmount(targetAmount, "KPI", false);
  validateBranchSalesKpiGradeBands(bands);
  return bands.map((band) => ({
    code: band.code,
    minCompletionBps: band.minCompletionBps,
    minimumActualAmount: ceilMultiplyByBasisPoints(targetAmount, band.minCompletionBps),
  }));
}
