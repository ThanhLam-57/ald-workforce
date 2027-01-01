import { DataGovernanceWorkspace } from "@/app/dashboard/data-governance-workspace";
import { listBranches } from "@/server/services";

import { requirePageActor } from "../page-access";

export default async function DataGovernancePage() {
  const actor = await requirePageActor(["GENERAL_MANAGER"]);
  const branches = await listBranches(actor);

  return (
    <DataGovernanceWorkspace
      branches={branches.map((branch) => ({
        id: branch.id,
        code: branch.code,
        name: branch.name,
      }))}
      isGeneralManager
    />
  );
}
