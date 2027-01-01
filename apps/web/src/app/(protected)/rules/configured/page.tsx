import { ConfiguredRuleCenter } from "@/app/dashboard/configured-rule-center";

import { requirePageActor } from "../../page-access";

export default async function ConfiguredRulesPage() {
  await requirePageActor(["GENERAL_MANAGER"]);

  return <ConfiguredRuleCenter isGeneralManager />;
}
