import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

// RTL은 각 테스트 후 자동 unmount를 보장하지 않는 설정이 있어 명시적으로 정리한다.
// 정리하지 않으면 이전 테스트에서 렌더링한 DOM이 남아 다음 테스트의 쿼리가
// "여러 요소가 매치됨" 에러를 낼 수 있다.
afterEach(() => {
  cleanup();
});
