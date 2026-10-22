import type { NextConfig } from "next";

// GitHub Pages(jung602.github.io/bookshelf)로 정적 배포할 때만 basePath를 붙인다.
const isGitHubPages = process.env.NODE_ENV === "production";
const BASE_PATH = isGitHubPages ? "/bookshelf" : "";

const nextConfig: NextConfig = {
  // 클라이언트 코드에서 public/ 에셋 경로를 만들 때 사용 (app/lib/paths.ts)
  env: {
    NEXT_PUBLIC_BASE_PATH: BASE_PATH,
  },
  ...(isGitHubPages
    ? {
        output: "export",
        trailingSlash: true,
        basePath: BASE_PATH,
        assetPrefix: `${BASE_PATH}/`,
        images: { unoptimized: true },
      }
    : {}),
};

export default nextConfig;
