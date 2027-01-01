import { branchSalesKpiPlanCreateSchema, branchSalesKpiPlanListQuerySchema } from "@ald/contracts";

import { requireActor } from "@/server/auth-context";
import {
  createBranchSalesKpiPlan,
  listBranchSalesKpiPlans,
} from "@/server/branch-sales-kpi-service";
import { json, parseJson, toErrorResponse } from "@/server/http";
import { getRequestMetadata } from "@/server/request-metadata";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireActor(request.headers);
    const url = new URL(request.url);
    const query = branchSalesKpiPlanListQuerySchema.parse({
      month: url.searchParams.get("month") || undefined,
    });
    return json({ data: await listBranchSalesKpiPlans(actor, query) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireActor(request.headers);
    const input = await parseJson(request, branchSalesKpiPlanCreateSchema);
    return json(
      { data: await createBranchSalesKpiPlan(actor, input, getRequestMetadata(request)) },
      { status: 201 },
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
