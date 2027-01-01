import { AdministrationWorkspace } from "@/app/dashboard/administration-workspace";
import { staffWorkspaceCapabilitiesFor } from "@/app/dashboard/staff-workspace-capabilities";
import { listBranches, listStaff } from "@/server/services";

import { requirePageActor } from "../page-access";

export default async function AdministrationPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER"]);
  const [branches, staff] = await Promise.all([listBranches(actor), listStaff(actor, new Date())]);

  return (
    <AdministrationWorkspace
      activeBranchOptions={branches
        .filter((branch) => branch.isActive)
        .map((branch) => ({
          id: branch.id,
          label: `${branch.code} — ${branch.name}`,
        }))}
      assignableStaffOptions={staff
        .filter((person) => person.employmentStatus !== "TERMINATED")
        .map((person) => ({
          id: person.id,
          label: `${person.staffCode} — ${person.fullName}`,
        }))}
      branchOptions={branches.map((branch) => ({
        id: branch.id,
        label: `${branch.code} — ${branch.name}`,
      }))}
      capabilities={staffWorkspaceCapabilitiesFor(actor.role)}
      staffOptions={staff.map((person) => ({
        id: person.id,
        label: `${person.staffCode} — ${person.fullName}`,
      }))}
    />
  );
}
