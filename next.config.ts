import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 只有自托管（例如以后迁到香港服务器，用 node .next/standalone/server.js 运行）时才在构建前设置
  // BUILD_STANDALONE=1。Vercel 和 Netlify 由各自的适配器打包，默认不启用，避免和适配器的产物冲突。
  ...(process.env.BUILD_STANDALONE === "1" ? { output: "standalone" as const } : {}),
};

export default nextConfig;
