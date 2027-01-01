import { SimpleRulesWorkspace } from "@/app/dashboard/simple-rules-workspace";
import { listBranches } from "@/server/services";

import { requirePageActor } from "../page-access";

export default async function RulesPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER"]);
  const isGeneralManager = actor.role === "GENERAL_MANAGER";
  const branches = await listBranches(actor);

  return (
    <SimpleRulesWorkspace
      branches={branches.map((branch) => ({
        id: branch.id,
        code: branch.code,
        name: branch.name,
        isActive: branch.isActive,
      }))}
      canEdit={isGeneralManager}
    />
  );
}
