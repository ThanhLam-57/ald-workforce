import { PenaltyRuleCenter } from "@/app/dashboard/penalty-rule-center";

import { requirePageActor } from "../../page-access";

export default async function PenaltyRulesPage() {
  await requirePageActor(["GENERAL_MANAGER"]);

  return <PenaltyRuleCenter />;
}
