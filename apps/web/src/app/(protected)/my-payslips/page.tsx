import { PayrollWorkspace } from "@/app/dashboard/payroll-workspace";

import { PageHeader } from "../page-header";
import { requirePageActor } from "../page-access";

export default async function MyPayslipsPage() {
  await requirePageActor(["LIVE_EMPLOYEE"]);

  return (
    <>
      <PageHeader title="Phiếu lương của tôi" />
      <PayrollWorkspace branches={[]} canManagePayroll={false} />
    </>
  );
}
