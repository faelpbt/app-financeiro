import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Comprovantes de até 10 MB chegam por server action (RN13).
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
};

export default nextConfig;
