const LOCAL_FALLBACK_SECRET = "local-only-change-me-ald-workforce-32-chars";

/**
 * Khóa ký session và mã hóa 2FA. Production phải khai báo tường minh: không suy ra từ
 * metadata hạ tầng (project ID, domain…) vì các giá trị đó không phải bí mật.
 */
export function resolveAuthSecret(environment: NodeJS.ProcessEnv = process.env): string {
  const secret = environment.BETTER_AUTH_SECRET?.trim();
  if (secret && !secret.includes("<") && !secret.includes(">")) {
    return secret;
  }
  if (environment.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET là bắt buộc trong production.");
  }
  return LOCAL_FALLBACK_SECRET;
}
