import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The 404 depends on this: without it, unmatched urls get Next's empty error shell, because the root layout
  // lives under [lang]. src/app/global-not-found.tsx is that 404; tests/e2e/pages.spec.ts guards it.
  experimental: { globalNotFound: true },
};

export default nextConfig;
