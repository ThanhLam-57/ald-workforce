import { BranchOverviewWorkspace } from "@/app/dashboard/branch-overview-workspace";
import { listBranches } from "@/server/services";

import { requirePageActor } from "../page-access";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function BranchOverviewPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER"]);
  const branches = await listBranches(actor);

  return (
    <BranchOverviewWorkspace
      branches={branches.map((branch) => ({
        id: branch.id,
        code: branch.code,
        name: branch.name,
      }))}
      isGeneralManager={actor.role === "GENERAL_MANAGER"}
    />
  );
}
