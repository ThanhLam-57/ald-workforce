import { DomainError } from "@ald/domain";

import { requireActor } from "@/server/auth-context";
import {
  connectLeaderboardQuerySchema,
  getConnectLeaderboard,
} from "@/server/connect-leaderboard-service";
import { json, toErrorResponse } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    if (process.env.WORKFORCE_CONNECT_LEADERBOARD_ENABLED !== "true") {
      throw new DomainError("NOT_FOUND", "Bảng xếp hạng ALD Connect chưa được bật.");
    }
    const actor = await requireActor(request.headers);
    const { searchParams } = new URL(request.url);
    const query = connectLeaderboardQuerySchema.parse({
      scope: searchParams.get("scope"),
      period: searchParams.get("period"),
      branchId: searchParams.get("branchId") ?? undefined,
    });
    return json({ data: await getConnectLeaderboard(actor, query) });
  } catch (error) {
    return toErrorResponse(error);
  }
}
