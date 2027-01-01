import { prisma } from "@ald/db";
import { afterAll, describe, expect, it } from "vitest";

import {
  clearSignInAttempts,
  registerSignInAttempt,
  SIGN_IN_ACCOUNT_MAX_ATTEMPTS,
  SIGN_IN_WINDOW_SECONDS,
  signInAttemptKey,
} from "./sign-in-rate-limit";

const username = `rate-${crypto.randomUUID()}`;
const key = signInAttemptKey("/sign-in/username", { username }, "203.0.113.5")!;

afterAll(async () => {
  await clearSignInAttempts(key);
  await prisma.$disconnect();
});

describe("giới hạn đăng nhập theo tài khoản", () => {
  it("tách khóa theo tài khoản và IP, không lưu định danh dạng rõ", () => {
    expect(key).not.toContain(username);
    expect(
      signInAttemptKey(
        "/sign-in/username",
        { username: ` ${username.toUpperCase()} ` },
        "203.0.113.5",
      ),
    ).toBe(key);
    expect(signInAttemptKey("/sign-in/username", { username }, "203.0.113.6")).not.toBe(key);
    expect(signInAttemptKey("/sign-in/username", { username: "khac" }, "203.0.113.5")).not.toBe(
      key,
    );
    expect(signInAttemptKey("/get-session", { username }, "203.0.113.5")).toBeNull();
  });

  it("chặn sau đủ số lần kể cả khi gửi đồng thời, mở lại khi hết cửa sổ", async () => {
    const now = Date.now();
    const results = await Promise.all(
      Array.from({ length: SIGN_IN_ACCOUNT_MAX_ATTEMPTS + 3 }, () =>
        registerSignInAttempt(key, now),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(SIGN_IN_ACCOUNT_MAX_ATTEMPTS);
    // Thử lại trong lúc bị chặn không được kéo dài thời gian chờ.
    expect(await registerSignInAttempt(key, now + 1_000)).toBe(false);
    expect(await registerSignInAttempt(key, now + SIGN_IN_WINDOW_SECONDS * 1_000 + 1)).toBe(true);
  });

  it("xóa bộ đếm sau khi đăng nhập đúng", async () => {
    await clearSignInAttempts(key);
    expect(await prisma.rateLimit.count({ where: { key } })).toBe(0);
  });
});
