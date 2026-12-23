import type { NextConfig } from "next";

// The site is exported as static files and served by the Cloudflare Worker.
// Only local development needs the proxy, because the Worker handles /api when deployed.
const config: NextConfig =
  process.env.NODE_ENV === "development"
    ? {
        rewrites: async () => [
          { source: "/api/:path*", destination: "http://localhost:8000/api/:path*" },
        ],
      }
    : { output: "export" };

export default config;
