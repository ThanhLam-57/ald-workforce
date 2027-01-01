import { ManagerKpiWorkspace } from "@/app/dashboard/manager-kpi-workspace";

import { requirePageActor } from "../page-access";

export default async function ManagerKpiPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER"]);

  return <ManagerKpiWorkspace isGeneralManager={actor.role === "GENERAL_MANAGER"} />;
}
