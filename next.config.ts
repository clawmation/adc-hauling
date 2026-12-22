import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // src/app/global-not-found.tsx: a 404 the server renders whole, since the root layout lives under [lang]
  experimental: { globalNotFound: true },
};

export default nextConfig;
