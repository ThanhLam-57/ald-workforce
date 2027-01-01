import { branchSalesKpiPolicyDraftUpdateSchema, idSchema } from "@ald/contracts";

import { requireActor } from "@/server/auth-context";
import { updateBranchSalesKpiPolicyDraft } from "@/server/branch-sales-kpi-service";
import { json, parseJson, toErrorResponse } from "@/server/http";
import { getRequestMetadata } from "@/server/request-metadata";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireActor(request.headers);
    const id = idSchema.parse((await context.params).id);
    const input = await parseJson(request, branchSalesKpiPolicyDraftUpdateSchema);
    return json({
      data: await updateBranchSalesKpiPolicyDraft(actor, id, input, getRequestMetadata(request)),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
