import { setupWorker } from "msw/browser";
import { handlers } from "@/mocks/handlers";

export const worker = setupWorker(...handlers);

/**
 * worker.start()가 끝나기 전에 나간 fetch는 MSW가 가로채지 못하고 그대로
 * Next.js 서버까지 도달해 404가 난다(서버엔 /api 라우트가 없으므로).
 * instrumentation-client.ts가 동적 import + fire-and-forget으로 start()를 호출하기
 * 때문에, 페이지의 useEffect가 그보다 먼저 fetch를 쏘는 경쟁이 생길 수 있다.
 * 이 Promise를 모듈 스코프에 캐시해 두고, src/lib/api.ts의 apiFetch가 매 요청 전에
 * await 하도록 해 항상 워커가 준비된 뒤에만 실제 fetch가 나가게 한다.
 */
let startPromise: Promise<void> | null = null;

export function ensureWorkerStarted(): Promise<void> {
  if (!startPromise) {
    startPromise = worker
      .start({ onUnhandledRequest: "bypass" })
      .then(() => undefined);
  }
  return startPromise;
}
