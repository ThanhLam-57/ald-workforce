import type { NextConfig } from "next";
import path from "node:path";

import { buildContentSecurityPolicy } from "./security-policy";

const development = process.env.NODE_ENV !== "production";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  outputFileTracingIncludes: {
    "/api/exports/company-report": ["assets/fonts/*"],
  },
  poweredByHeader: false,
  experimental: {
    // Mặc định Next cắt body ở 10 MB khi có proxy.ts, làm hỏng file import hợp lệ tới 20 MB.
    // Từng route vẫn tự giới hạn dung lượng chặt hơn khi đọc body.
    proxyClientMaxBodySize: "21mb",
  },
  reactStrictMode: true,
  serverExternalPackages: ["@prisma/adapter-pg", "pdfkit", "pg"],
  transpilePackages: ["@ald/contracts", "@ald/db", "@ald/domain", "@ald/ui"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          {
            key: "Content-Security-Policy",
            value: buildContentSecurityPolicy({
              development,
              storageEndpoint: process.env.S3_PUBLIC_ENDPOINT ?? process.env.S3_ENDPOINT,
            }),
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
