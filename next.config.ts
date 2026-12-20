import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Not pptxgenjs: its module file is not marked as one, so Vercel's Node refuses to load it. Bundled, it works everywhere.
  serverExternalPackages: ["@electric-sql/pglite", "unpdf", "@napi-rs/canvas", "mammoth", "xlsx", "jszip"],
  poweredByHeader: false,
  // No round "N" badge in the corner during `npm run dev` (it sat on top of the studio). Errors still show.
  devIndicators: false,
  experimental: {
    serverActions: { bodySizeLimit: "20mb" },
    // src/proxy.ts makes Next buffer every request body through the proxy, which truncates bodies above 10MB by default.
    // /api/documents accepts up to 6 files × 15MB, so allow that plus multipart overhead. Route handlers still enforce
    // their own per-file and per-request limits.
    proxyClientMaxBodySize: "96mb",
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
