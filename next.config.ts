import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "image.tmdb.org" },
      { protocol: "https", hostname: "bamabin.com" },
      { protocol: "https", hostname: "www.bamabin.com" },
      { protocol: "https", hostname: "api.teamworlkapi.top" },
    ],
  },
};

export default nextConfig;
