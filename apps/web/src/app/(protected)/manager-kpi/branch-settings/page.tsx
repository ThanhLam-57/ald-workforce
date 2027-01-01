import { BranchSalesKpiSettingsWorkspace } from "@/app/dashboard/branch-sales-kpi-settings-workspace";

import { requirePageActor } from "../../page-access";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ManagerKpiBranchSettingsPage() {
  await requirePageActor(["GENERAL_MANAGER"]);

  return <BranchSalesKpiSettingsWorkspace />;
}
