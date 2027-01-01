import { branchSalesKpiPolicyPublishSchema, idSchema } from "@ald/contracts";

import { requireActor } from "@/server/auth-context";
import { publishBranchSalesKpiPolicyVersion } from "@/server/branch-sales-kpi-service";
import { json, parseJson, toErrorResponse } from "@/server/http";
import { getRequestMetadata } from "@/server/request-metadata";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireActor(request.headers);
    const id = idSchema.parse((await context.params).id);
    const input = await parseJson(request, branchSalesKpiPolicyPublishSchema);
    return json({
      data: await publishBranchSalesKpiPolicyVersion(actor, id, input, getRequestMetadata(request)),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
