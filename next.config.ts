import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Scans de BL signés : 8 Mo max (cf. lib/bons-livraison.ts) + marge multipart.
    serverActions: { bodySizeLimit: "9mb" },
  },
};

export default nextConfig;
