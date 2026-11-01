import type { NextConfig } from "next";
import {
  API_PROXY_TIMEOUT_MS,
  apiProxyRewrites,
  assertApiProxyConfig,
} from "./src/lib/api-proxy";

// 배포용 동일 출처 프록시. BACKEND_ORIGIN이 없으면(로컬 개발·MSW) 아무것도 바꾸지 않는다.
// 두 값 모두 빌드할 때 확정되므로 바꾸면 다시 빌드해야 한다.
const backendOrigin = process.env.BACKEND_ORIGIN;
assertApiProxyConfig(process.env.NEXT_PUBLIC_API_BASE_URL, backendOrigin);

const nextConfig: NextConfig = {
  async rewrites() {
    return apiProxyRewrites(backendOrigin);
  },
  experimental: {
    proxyTimeout: API_PROXY_TIMEOUT_MS,
  },
};

export default nextConfig;
