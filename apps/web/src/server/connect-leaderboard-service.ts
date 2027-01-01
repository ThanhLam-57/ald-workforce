import { prisma } from "@ald/db";
import {
  DomainError,
  rankConnectSales,
  toBusinessDateString,
  type ActorContext,
} from "@ald/domain";
import { z } from "zod";

import { parseBusinessDate } from "./business-date";

export const connectLeaderboardQuerySchema = z.object({
  scope: z.enum(["facility", "company"]),
  period: z.enum(["day", "month"]),
  branchId: z.uuid().optional(),
});

export async function getConnectLeaderboard(
  actor: ActorContext,
  query: z.infer<typeof connectLeaderboardQuerySchema>,
  now = new Date(),
) {
  const canViewCompany = actor.role === "GENERAL_MANAGER" || actor.role === "LIVE_EMPLOYEE";
  if (query.scope === "company" && !canViewCompany) {
    throw new DomainError("FORBIDDEN", "Bạn không có quyền xem bảng xếp hạng toàn ALD.");
  }
  if (actor.role !== "GENERAL_MANAGER" && !actor.staffId) {
    throw new DomainError("FORBIDDEN", "Tài khoản chưa được liên kết với hồ sơ nhân viên.");
  }

  const companyId = actor.companyId;
  const businessDate = toBusinessDateString(now);
  const today = parseBusinessDate(businessDate);
  const start =
    query.period === "day" ? today : parseBusinessDate(`${businessDate.slice(0, 7)}-01`);
  const branches = await prisma.branch.findMany({
    where: {
      companyId,
      isActive: true,
      ...(actor.role !== "GENERAL_MANAGER" && {
        assignments: {
          some: {
            companyId,
            staffId: actor.staffId!,
            assignmentType: {
              in:
                actor.role === "LIVE_EMPLOYEE"
                  ? ["MEMBER"]
                  : ["PRIMARY_MANAGER", "SECONDARY_MANAGER"],
            },
            archivedAt: null,
            effectiveFrom: { lte: today },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: today } }],
            staff: { companyId, archivedAt: null, employmentStatus: { not: "TERMINATED" } },
          },
        },
      }),
    },
    select: { id: true, name: true },
    orderBy: { code: "asc" },
  });
  if (actor.role !== "GENERAL_MANAGER" && branches.length === 0) {
    throw new DomainError("FORBIDDEN", "Bạn không có cơ sở công tác đủ quyền xem bảng xếp hạng.");
  }

  const branch =
    query.scope === "facility"
      ? query.branchId
        ? branches.find((candidate) => candidate.id === query.branchId)
        : branches[0]
      : null;
  if (query.scope === "facility" && !branch) {
    throw new DomainError("FORBIDDEN", "Bạn không có quyền xem bảng xếp hạng của cơ sở này.");
  }

  const attendances = await prisma.attendanceDay.findMany({
    where: {
      companyId,
      ...(branch ? { branchId: branch.id } : { branch: { companyId, isActive: true } }),
      archivedAt: null,
      businessDate: { gte: start, lte: today },
      status: { in: ["DRAFT", "PRESENT"] },
      staff: { companyId, archivedAt: null, employmentStatus: { not: "TERMINATED" } },
      liveMetric: { companyId, revenueUnit: "COIN", revenueScale: 1, revenueAmount: { gt: 0n } },
    },
    select: {
      staffId: true,
      branchId: true,
      businessDate: true,
      branch: { select: { name: true } },
      liveMetric: { select: { branchId: true, revenueAmount: true } },
      staff: {
        select: {
          staffCode: true,
          fullName: true,
          streamingAlias: true,
          assignments: {
            where: {
              companyId,
              assignmentType: "MEMBER",
              archivedAt: null,
              effectiveFrom: { lte: today },
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: start } }],
            },
            select: { branchId: true, effectiveFrom: true, effectiveTo: true },
          },
        },
      },
    },
  });
  const ranked = rankConnectSales(
    attendances.flatMap((attendance) => {
      const { businessDate, staff, liveMetric } = attendance;
      const recordedForMember = staff.assignments.some(
        (assignment) =>
          assignment.branchId === attendance.branchId &&
          assignment.effectiveFrom <= businessDate &&
          (assignment.effectiveTo === null || assignment.effectiveTo > businessDate),
      );
      if (!liveMetric || liveMetric.branchId !== attendance.branchId || !recordedForMember)
        return [];
      return [
        {
          staffId: attendance.staffId,
          staffCode: staff.staffCode,
          name: staff.streamingAlias?.trim() || staff.fullName,
          branchName: attendance.branch.name,
          businessDate,
          coins: liveMetric.revenueAmount,
        },
      ];
    }),
  );
  const viewerIndex = ranked.findIndex((entry) => entry.staffId === actor.staffId);
  const viewer = ranked[viewerIndex];

  return {
    scope: query.scope,
    period: query.period,
    asOf: now.toISOString(),
    businessDate,
    canViewCompany,
    branch: branch ?? null,
    branches,
    entries: ranked.slice(0, branch ? 3 : 10).map(({ rank, name, branchName, coins }) => ({
      rank,
      name,
      branchName,
      coins: coins.toString(),
    })),
    viewer: viewer
      ? {
          rank: viewer.rank,
          coins: viewer.coins.toString(),
          nextCoins: ranked[viewerIndex - 1]?.coins.toString() ?? null,
        }
      : null,
  };
}
