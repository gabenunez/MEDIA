/** @type {import('next').NextConfig} */
const nextConfig = {
  trailingSlash: true,
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 86400,
  },
  agentRules: false,
  outputFileTracingRoot: new URL("../../", import.meta.url).pathname,
};

export default nextConfig;
