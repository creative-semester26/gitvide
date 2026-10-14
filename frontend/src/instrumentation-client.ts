/**
 * 개발 환경에서 MSW 워커를 등록한다. Next.js가 하이드레이션 전에 이 파일을 실행하므로,
 * 화면의 첫 fetch부터 목업 핸들러(src/mocks/handlers.ts)가 응답을 가로챌 수 있다.
 * 프로덕션 빌드와 실제 백엔드를 쓰는 경우(NEXT_PUBLIC_API_BASE_URL 설정)에는 실행하지 않는다.
 */
if (
  process.env.NODE_ENV === "development" &&
  !process.env.NEXT_PUBLIC_API_BASE_URL
) {
  import("@/mocks/browser").then(({ ensureWorkerStarted }) => {
    ensureWorkerStarted();
  });
}
