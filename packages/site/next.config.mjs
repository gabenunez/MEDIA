/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  agentRules: false,
  outputFileTracingRoot: new URL("../../", import.meta.url).pathname,
};

export default nextConfig;
