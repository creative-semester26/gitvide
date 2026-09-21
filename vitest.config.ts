import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * 순수 로직(트리 변환·진행률 집계·응답 파싱·시각 변환)과 목 API 계약을 검증한다.
 * 화면 렌더링 테스트는 아직 포함하지 않는다.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
