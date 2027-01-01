import { StaffWorkspace } from "@/app/dashboard/staff-workspace";
import { staffWorkspaceCapabilitiesFor } from "@/app/dashboard/staff-workspace-capabilities";
import { listBranchStaff, listStaffOnboardingBranches } from "@/server/staff-onboarding-service";

import { requirePageActor } from "../page-access";

export default async function StaffPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER"]);
  const [branches, staff] = await Promise.all([
    listStaffOnboardingBranches(actor),
    listBranchStaff(actor),
  ]);

  return (
    <StaffWorkspace
      capabilities={staffWorkspaceCapabilitiesFor(actor.role)}
      initialBranches={branches}
      initialStaff={staff}
    />
  );
}
