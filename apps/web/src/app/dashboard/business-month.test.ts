import { describe, expect, it } from "vitest";

import { currentBusinessMonth } from "./business-month";

describe("currentBusinessMonth", () => {
  it("chuyển tháng đúng nửa đêm giờ Việt Nam", () => {
    expect(currentBusinessMonth(new Date("2026-07-31T16:59:59.999Z"))).toBe("2026-07");
    expect(currentBusinessMonth(new Date("2026-07-31T17:00:00.000Z"))).toBe("2026-08");
  });

  it("chuyển năm đúng nửa đêm giờ Việt Nam", () => {
    expect(currentBusinessMonth(new Date("2026-12-31T17:00:00.000Z"))).toBe("2027-01");
  });
});
