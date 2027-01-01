import { describe, expect, it } from "vitest";

import { rankConnectSales } from "./connect-leaderboard.js";

describe("rankConnectSales", () => {
  it("totals xu precisely across facilities and displays the latest recorded facility", () => {
    const oldDate = new Date("2026-11-01");
    const newDate = new Date("2026-11-02");
    const seller = { staffId: "a", staffCode: "LIVE01", name: "A" };

    const rows = rankConnectSales([
      { ...seller, businessDate: newDate, branchName: "Cơ sở mới", coins: 3n },
      { ...seller, businessDate: oldDate, branchName: "Cơ sở cũ", coins: 9007199254740992n },
      {
        staffId: "b",
        staffCode: "LIVE02",
        name: "B",
        branchName: "Cơ sở cũ",
        businessDate: oldDate,
        coins: 9007199254740994n,
      },
    ]);

    expect(
      rows.map(({ name, coins, branchName, rank }) => ({ name, coins, branchName, rank })),
    ).toEqual([
      { name: "A", coins: 9007199254740995n, branchName: "Cơ sở mới", rank: 1 },
      { name: "B", coins: 9007199254740994n, branchName: "Cơ sở cũ", rank: 2 },
    ]);
  });

  it("uses the staff code to place equal coin totals in a stable order", () => {
    const sale = { businessDate: new Date("2026-11-01"), branchName: "Cơ sở", coins: 12n };
    const rows = rankConnectSales([
      { ...sale, staffId: "b", staffCode: "LIVE02", name: "B" },
      { ...sale, staffId: "a", staffCode: "LIVE01", name: "A" },
    ]);

    expect(rows.map(({ name, rank }) => [name, rank])).toEqual([
      ["A", 1],
      ["B", 2],
    ]);
  });
});
