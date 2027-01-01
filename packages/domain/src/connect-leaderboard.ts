export type ConnectSalesRow = Readonly<{
  staffId: string;
  staffCode: string;
  name: string;
  branchName: string;
  businessDate: Date;
  coins: bigint;
}>;

export function rankConnectSales(rows: readonly ConnectSalesRow[]) {
  const totals = new Map<string, ConnectSalesRow>();
  for (const row of rows) {
    const previous = totals.get(row.staffId);
    const latest = !previous || row.businessDate > previous.businessDate ? row : previous;
    totals.set(row.staffId, { ...latest, coins: (previous?.coins ?? 0n) + row.coins });
  }

  return [...totals.values()]
    .sort((left, right) => {
      if (left.coins !== right.coins) return left.coins > right.coins ? -1 : 1;
      return (
        left.staffCode.localeCompare(right.staffCode, "vi") ||
        left.staffId.localeCompare(right.staffId)
      );
    })
    .map((row, index) => ({ ...row, rank: index + 1 }));
}
