import { branchSalesKpiPolicyDraftCreateSchema } from "@ald/contracts";

import { requireActor } from "@/server/auth-context";
import { createBranchSalesKpiPolicyDraft } from "@/server/branch-sales-kpi-service";
import { json, parseJson, toErrorResponse } from "@/server/http";
import { getRequestMetadata } from "@/server/request-metadata";

export async function POST(request: Request) {
  try {
    const actor = await requireActor(request.headers);
    const input = await parseJson(request, branchSalesKpiPolicyDraftCreateSchema);
    return json(
      { data: await createBranchSalesKpiPolicyDraft(actor, input, getRequestMetadata(request)) },
      { status: 201 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
