import { describe, expect, it } from "vitest";

import { isIntegerInputValue, normalizeIntegerInput, groupThousands } from "./integer-input-value";

describe("normalizeIntegerInput", () => {
  it.each([
    ["1500000", "1500000"],
    ["1.500.000", "1500000"],
    ["1,500,000", "1500000"],
    ["1 500 000", "1500000"],
    [" 1.500 ", "1500"],
    ["-1.500", "-1500"],
    ["", ""],
  ])("chuẩn hóa %j thành %j", (input, expected) => {
    expect(normalizeIntegerInput(input)).toBe(expected);
  });

  it.each(["1.5", "1,5", "1500.000", "1.500,000", "1.500.00", "abc", "1e6"])(
    "không đoán giá trị của %j",
    (input) => {
      expect(normalizeIntegerInput(input)).toBe(input);
      expect(isIntegerInputValue(normalizeIntegerInput(input))).toBe(false);
    },
  );

  it("chỉ nhận số âm khi ô cho phép", () => {
    expect(isIntegerInputValue("-5")).toBe(false);
    expect(isIntegerInputValue("-5", true)).toBe(true);
  });
});

describe("groupThousands", () => {
  it.each([
    ["0", "0"],
    ["999", "999"],
    ["1000", "1.000"],
    ["26440000", "26.440.000"],
    ["-1000000", "-1.000.000"],
    ["9007199254740993", "9.007.199.254.740.993"],
    ["", ""],
    ["1.5", "1.5"],
  ])("%s thành %s", (input, expected) => {
    expect(groupThousands(input)).toBe(expected);
  });
});
