/**
 * 개발 환경에서 MSW 워커를 등록한다. Next.js가 하이드레이션 전에 이 파일을 실행하므로,
 * 화면의 첫 fetch부터 목업 핸들러(src/mocks/handlers.ts)가 응답을 가로챌 수 있다.
 * 프로덕션 빌드에서는 실행하지 않는다 — 실제 API 연동 전까지만 쓰는 임시 장치.
 */
if (process.env.NODE_ENV === "development") {
  import("@/mocks/browser").then(({ worker }) => {
    worker.start({
      onUnhandledRequest: "bypass",
    });
  });
}
