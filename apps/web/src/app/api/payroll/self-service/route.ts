import { payslipSelfServiceSettingUpdateSchema } from "@ald/contracts";

import { requireActor } from "@/server/auth-context";
import { json, parseJson, toErrorResponse } from "@/server/http";
import {
  getPayslipSelfServiceSetting,
  updatePayslipSelfServiceSetting,
} from "@/server/payroll-service";
import { getRequestMetadata } from "@/server/request-metadata";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await requireActor(request.headers);
    return json({ data: await getPayslipSelfServiceSetting(actor) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await requireActor(request.headers);
    const input = await parseJson(request, payslipSelfServiceSettingUpdateSchema);
    return json({
      data: await updatePayslipSelfServiceSetting(actor, input, getRequestMetadata(request)),
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
