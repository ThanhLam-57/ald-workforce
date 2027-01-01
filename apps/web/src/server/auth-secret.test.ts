import { describe, expect, it } from "vitest";

import { resolveAuthSecret } from "./auth-secret";

function env(values: Record<string, string>): NodeJS.ProcessEnv {
  return { NODE_ENV: "production", ...values };
}

describe("resolveAuthSecret", () => {
  it("dùng secret được khai báo", () => {
    expect(resolveAuthSecret(env({ BETTER_AUTH_SECRET: " explicit-secret " }))).toBe(
      "explicit-secret",
    );
  });

  it("không suy secret từ metadata Railway trong production", () => {
    expect(() =>
      resolveAuthSecret(
        env({ RAILWAY_PROJECT_ID: "project", RAILWAY_PUBLIC_DOMAIN: "app.up.railway.app" }),
      ),
    ).toThrow("BETTER_AUTH_SECRET");
  });

  it("từ chối placeholder trong production", () => {
    expect(() => resolveAuthSecret(env({ BETTER_AUTH_SECRET: "<random-secret>" }))).toThrow(
      "BETTER_AUTH_SECRET",
    );
  });

  it("chỉ dùng giá trị mặc định ngoài production", () => {
    expect(resolveAuthSecret(env({ NODE_ENV: "development" }))).not.toBe("");
  });
});
