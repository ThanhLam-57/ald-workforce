import { BranchSalesKpiAssignmentWorkspace } from "@/app/dashboard/branch-sales-kpi-assignment-workspace";

import { requirePageActor } from "../../page-access";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ManagerKpiAssignmentFormsPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER"]);

  return <BranchSalesKpiAssignmentWorkspace isGeneralManager={actor.role === "GENERAL_MANAGER"} />;
}
