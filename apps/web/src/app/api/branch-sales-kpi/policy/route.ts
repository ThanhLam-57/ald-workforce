import { requireActor } from "@/server/auth-context";
import { getBranchSalesKpiPolicy } from "@/server/branch-sales-kpi-service";
import { json, toErrorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    return json({ data: await getBranchSalesKpiPolicy(await requireActor(request.headers)) });
  } catch (error) {
    return toErrorResponse(error);
  }
}
