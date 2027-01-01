"use client";

import { Button } from "@ald/ui";
import { useRouter } from "next/navigation";
import { useCallback, useTransition } from "react";

import { useReportingAutoRefresh } from "./use-reporting-auto-refresh";

export function DashboardFreshness() {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const refresh = useCallback(() => {
    startTransition(() => router.refresh());
  }, [router]);

  useReportingAutoRefresh(refresh);

  return (
    <Button
      disabled={refreshing}
      onClick={refresh}
      title="Số liệu tự cập nhật mỗi 30 giây"
      type="button"
      variant="secondary"
    >
      {refreshing ? "Đang cập nhật…" : "Cập nhật ngay"}
    </Button>
  );
}
