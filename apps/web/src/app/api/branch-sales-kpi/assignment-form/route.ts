import { branchSalesKpiAssignmentQuerySchema } from "@ald/contracts";

import { requireActor } from "@/server/auth-context";
import { getBranchSalesKpiAssignmentForm } from "@/server/branch-sales-kpi-service";
import { json, toErrorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireActor(request.headers);
    const url = new URL(request.url);
    const query = branchSalesKpiAssignmentQuerySchema.parse({
      month: url.searchParams.get("month") || undefined,
      branchId: url.searchParams.get("branchId") || undefined,
    });
    return json({ data: await getBranchSalesKpiAssignmentForm(actor, query) });
  } catch (error) {
    return toErrorResponse(error);
  }
}
