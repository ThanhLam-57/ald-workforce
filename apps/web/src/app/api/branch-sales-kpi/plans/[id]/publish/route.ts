import { branchSalesKpiPlanPublishSchema, idSchema } from "@ald/contracts";

import { requireActor } from "@/server/auth-context";
import { publishBranchSalesKpiPlan } from "@/server/branch-sales-kpi-service";
import { json, parseJson, toErrorResponse } from "@/server/http";
import { getRequestMetadata } from "@/server/request-metadata";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireActor(request.headers);
    const id = idSchema.parse((await context.params).id);
    const input = await parseJson(request, branchSalesKpiPlanPublishSchema);
    return json({
      data: await publishBranchSalesKpiPlan(actor, id, input, getRequestMetadata(request)),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
