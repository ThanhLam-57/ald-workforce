import { branchSalesKpiPlanUpdateSchema, idSchema } from "@ald/contracts";

import { requireActor } from "@/server/auth-context";
import { getBranchSalesKpiPlan, updateBranchSalesKpiPlan } from "@/server/branch-sales-kpi-service";
import { json, parseJson, toErrorResponse } from "@/server/http";
import { getRequestMetadata } from "@/server/request-metadata";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const id = idSchema.parse((await context.params).id);
    return json({ data: await getBranchSalesKpiPlan(await requireActor(request.headers), id) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireActor(request.headers);
    const id = idSchema.parse((await context.params).id);
    const input = await parseJson(request, branchSalesKpiPlanUpdateSchema);
    return json({
      data: await updateBranchSalesKpiPlan(actor, id, input, getRequestMetadata(request)),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
