import { PayrollWorkspace } from "@/app/dashboard/payroll-workspace";
import { PayslipSelfServiceToggle } from "@/app/dashboard/payslip-self-service-toggle";

import { getPayslipSelfServiceSetting, listPayrollBranches } from "@/server/payroll-service";

import { requirePageActor } from "../page-access";

export default async function PayrollPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER"]);
  const [branches, selfServiceSetting] = await Promise.all([
    listPayrollBranches(actor),
    getPayslipSelfServiceSetting(actor),
  ]);

  return (
    <>
      <PayrollWorkspace
        branches={branches.map((branch) => ({
          id: branch.id,
          code: branch.code,
          name: branch.name,
        }))}
        canManagePayroll
      />
      <PayslipSelfServiceToggle initialSetting={selfServiceSetting} />
    </>
  );
}
