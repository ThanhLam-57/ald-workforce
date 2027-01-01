import { CompanyIntelligenceWorkspace } from "@/app/dashboard/company-intelligence-workspace";
import { ManagerCompanyReportWorkspace } from "@/app/dashboard/manager-company-report-workspace";
import { listBranches } from "@/server/services";

import { requirePageActor } from "../page-access";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CompanyReportPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER"]);
  const branches = await listBranches(actor);
  const branchOptions = branches.map((branch) => ({
    id: branch.id,
    code: branch.code,
    name: branch.name,
  }));

  return actor.role === "TRAINING_MANAGER" ? (
    <ManagerCompanyReportWorkspace branches={branchOptions} />
  ) : (
    <CompanyIntelligenceWorkspace branches={branchOptions} />
  );
}
