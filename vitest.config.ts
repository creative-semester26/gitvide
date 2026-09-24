import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * 순수 로직(트리 변환·진행률 집계·응답 파싱·시각 변환), 목 API 계약,
 * 화면 렌더링·상호작용(*.test.tsx)을 검증한다.
 * jsdom 환경은 순수 로직(*.test.ts) 테스트에도 영향을 주지 않는다.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./vitest.setup.ts"],
  },
});
