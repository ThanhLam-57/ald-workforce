import { BranchSalesKpiReportWorkspace } from "@/app/dashboard/branch-sales-kpi-report-workspace";

import { requirePageActor } from "../../page-access";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ManagerKpiReportsPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER"]);

  return <BranchSalesKpiReportWorkspace isGeneralManager={actor.role === "GENERAL_MANAGER"} />;
}
