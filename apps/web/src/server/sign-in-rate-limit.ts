import { createHash } from "node:crypto";

import { prisma } from "@ald/db";

export const SIGN_IN_WINDOW_SECONDS = 10 * 60;
/** Số lần sai liên tiếp cho một tài khoản từ một địa chỉ IP. */
export const SIGN_IN_ACCOUNT_MAX_ATTEMPTS = 10;
/** Cả cơ sở có thể dùng chung một IP Wi-Fi nên giới hạn theo IP phải rộng hơn. */
export const SIGN_IN_IP_MAX_ATTEMPTS = 60;

const SIGN_IN_PATHS = new Set(["/sign-in/email", "/sign-in/username"]);

/**
 * Khóa gồm cả IP để người ngoài không thể cố tình nhập sai nhằm khóa tài khoản của người khác.
 * Định danh được băm, không lưu email/tên đăng nhập vào bảng rate limit.
 */
export function signInAttemptKey(path: string, body: unknown, ip: string | null): string | null {
  if (!SIGN_IN_PATHS.has(path) || !body || typeof body !== "object") return null;
  const { email, username } = body as { email?: unknown; username?: unknown };
  const identifier = path === "/sign-in/email" ? email : username;
  if (typeof identifier !== "string" || identifier.trim() === "") return null;
  const digest = createHash("sha256")
    .update(`${ip ?? "unknown"}\n${identifier.trim().toLowerCase()}`)
    .digest("hex");
  return `sign-in-account:${digest}`;
}

/** Ghi nhận một lần thử; trả về false khi đã vượt giới hạn trong cửa sổ hiện tại. */
export async function registerSignInAttempt(key: string, now = Date.now()): Promise<boolean> {
  const cutoff = BigInt(now - SIGN_IN_WINDOW_SECONDS * 1_000);
  const [result] = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "rate_limits" ("id", "key", "count", "lastRequest")
    VALUES (${crypto.randomUUID()}::uuid, ${key}, 1, ${BigInt(now)})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "rate_limits"."lastRequest" < ${cutoff} THEN 1
        ELSE "rate_limits"."count" + 1
      END,
      "lastRequest" = CASE
        WHEN "rate_limits"."lastRequest" < ${cutoff} THEN ${BigInt(now)}
        ELSE "rate_limits"."lastRequest"
      END
    RETURNING "count"
  `;
  return result !== undefined && result.count <= SIGN_IN_ACCOUNT_MAX_ATTEMPTS;
}

export async function clearSignInAttempts(key: string): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { key } });
}
