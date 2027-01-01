import { prisma } from "@ald/db";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getIp } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { admin as adminPlugin, twoFactor, username } from "better-auth/plugins";

import {
  authAccessControl,
  generalManagerAuthRole,
  liveEmployeeAuthRole,
  trainingManagerAuthRole,
} from "./auth-permissions";
import { resolveAppUrl, resolveTrustedOrigins } from "./app-url";
import { resolveAuthSecret } from "./auth-secret";
import {
  clearSignInAttempts,
  registerSignInAttempt,
  SIGN_IN_IP_MAX_ATTEMPTS,
  SIGN_IN_WINDOW_SECONDS,
  signInAttemptKey,
} from "./sign-in-rate-limit";

const appUrl = resolveAppUrl();
const secret = resolveAuthSecret();
const trustedOrigins = resolveTrustedOrigins(appUrl);

export const auth = betterAuth({
  appName: "ALD Workforce",
  baseURL: appUrl,
  secret,
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  advanced: {
    database: {
      generateId: "uuid",
    },
    ipAddress: {
      ipAddressHeaders: ["x-forwarded-for", "x-real-ip", "cf-connecting-ip"],
      trustedProxies: [
        "127.0.0.1/32",
        "::1/128",
        "10.0.0.0/8",
        "100.64.0.0/10",
        "169.254.0.0/16",
        "172.16.0.0/12",
        "192.168.0.0/16",
        "fc00::/7",
        "fe80::/10",
      ],
    },
    useSecureCookies: process.env.NODE_ENV === "production",
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
  },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
  },
  user: {
    additionalFields: {
      companyId: {
        type: "string",
        required: true,
        input: true,
      },
      staffId: {
        type: "string",
        required: false,
        input: true,
      },
      active: {
        type: "boolean",
        required: true,
        defaultValue: true,
        input: true,
      },
      canManagePayroll: {
        type: "boolean",
        required: true,
        defaultValue: false,
        input: true,
      },
      version: {
        type: "number",
        required: true,
        defaultValue: 1,
        input: false,
      },
      mustChangePassword: {
        type: "boolean",
        required: true,
        defaultValue: false,
        input: false,
      },
      invitedAt: {
        type: "date",
        required: false,
        input: false,
      },
      passwordChangedAt: {
        type: "date",
        required: false,
        input: false,
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 12,
    updateAge: 60 * 60,
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/email": { window: SIGN_IN_WINDOW_SECONDS, max: SIGN_IN_IP_MAX_ATTEMPTS },
      "/sign-in/username": { window: SIGN_IN_WINDOW_SECONDS, max: SIGN_IN_IP_MAX_ATTEMPTS },
      "/two-factor/verify-totp": { window: 300, max: 8 },
      "/two-factor/verify-backup-code": { window: 300, max: 5 },
      "/change-password": { window: 600, max: 5 },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (!ctx.request) return;
      const key = signInAttemptKey(ctx.path, ctx.body, getIp(ctx.request, ctx.context.options));
      if (key && !(await registerSignInAttempt(key))) {
        throw new APIError("TOO_MANY_REQUESTS", {
          message: "Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 10 phút.",
        });
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (!ctx.request || ctx.context.returned instanceof APIError) return;
      const key = signInAttemptKey(ctx.path, ctx.body, getIp(ctx.request, ctx.context.options));
      if (key) await clearSignInAttempts(key);
    }),
  },
  trustedOrigins,
  disabledPaths: [
    "/sign-up/email",
    "/is-username-available",
    "/admin/remove-user",
    "/update-user",
    "/change-password",
    "/change-email",
    "/delete-user",
  ],
  telemetry: {
    enabled: false,
  },
  plugins: [
    username({
      minUsernameLength: 3,
      maxUsernameLength: 30,
    }),
    adminPlugin({
      ac: authAccessControl,
      defaultRole: "LIVE_EMPLOYEE",
      roles: {
        GENERAL_MANAGER: generalManagerAuthRole,
        TRAINING_MANAGER: trainingManagerAuthRole,
        LIVE_EMPLOYEE: liveEmployeeAuthRole,
      },
    }),
    twoFactor({
      issuer: "ALD Workforce",
      twoFactorCookieMaxAge: 10 * 60,
      trustDeviceMaxAge: 14 * 24 * 60 * 60,
      accountLockout: {
        enabled: true,
        maxFailedAttempts: 8,
        durationSeconds: 15 * 60,
      },
    }),
    nextCookies(),
  ],
});
